import { createHash } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BookSearchIndex } from '../../src/read/bookSearchIndex';
import { searchIndexedPages } from '../../src/read/searchEngine';
import { parseSearchQuery } from '../../src/read/searchQuery';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { BookStore } from '../../src/store/bookStore';
import { PdfWorkerClient, type WorkerLike } from '../../src/worker/PdfWorkerClient';
import type { RequestMessage, ResponseMessage } from '../../src/worker/protocol';
import { HostError, WorkerHost } from '../../src/worker/workerHost';
import { memoryAdapter } from '../scanJob/scanFixtures';
import { PLUGIN_DIR } from '../scanJob/scanJobFixtures';

/**
 * Real worker (`WorkerHost` + `PdfWorkerClient` + MuPDF) tests for the book search index:
 * full build on a generated PDF, yielding to page renders, partial search during build,
 * scanned PDF detection, and disk cache read/write/corrupt-rebuild/forget.
 */

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

const indexWith = (client: PdfWorkerClient) => (pages: readonly number[], signal: AbortSignal, budgetMs?: number) =>
  client.call({ method: 'index-pages', pages, ...(budgetMs !== undefined ? { budgetMs } : {}) }, { lane: 'index', signal });

async function makeTestPdf(pageCount: number, scanned = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const body = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let page = 0; page < pageCount; page++) {
    const pdfPage = doc.addPage([612, 792]);
    if (scanned) continue;
    pdfPage.drawText(`Chapter ${page + 1} Emberwatch`, { x: 54, y: 730, size: 18, font: bold });
    for (let line = 0; line < 14; line++) {
      const text = page === pageCount - 1 && line === 10
        ? 'A rare obsidian sundial rests beneath the arch.'
        : `Ordinary chronicle line ${line + 1} on page ${page + 1} of the hollow bridge.`;
      pdfPage.drawText(text, { x: 54, y: 690 - line * 14, size: 10, font: body });
    }
    pdfPage.drawText(String(page + 1), { x: 540, y: 30, size: 10, font: body });
  }
  return new Uint8Array(await doc.save());
}

/** Real `WorkerHost` wrapped as a `WorkerLike`, recording every request method in execution order. */
function realWorker(log: string[], gate?: { readonly pause?: () => Promise<void> }): WorkerLike {
  const host = new WorkerHost({ loadRuntime: loadMupdf, sha256: (bytes) => Promise.resolve(sha256(bytes)) });
  const listeners: ((event: MessageEvent<ResponseMessage>) => void)[] = [];
  const reply = (data: ResponseMessage): void => listeners.forEach((listener) => listener(new MessageEvent('message', { data })));
  let queue = Promise.resolve();
  let stopped = false;
  return {
    postMessage: ({ id, request }: RequestMessage) => {
      queue = queue.then(async () => {
        if (stopped) return;
        log.push(
          request.method === 'render'
            ? `render:${request.page}`
            : request.method === 'index-pages'
              ? `index-pages:${request.pages[0] ?? -1}`
              : request.method,
        );
        if (request.method === 'index-pages' && gate?.pause) await gate.pause();
        if (stopped) return;
        reply({ id, started: true });
        try {
          const { result } = await host.handle(request);
          if (!stopped) reply({ id, ok: true, result });
        } catch (error: unknown) {
          if (!stopped) reply({ id, ok: false, kind: error instanceof HostError ? error.kind : 'internal', message: String(error) });
        }
      });
    },
    addEventListener: (type: 'message' | 'error', listener: (event: never) => void) => {
      if (type === 'message') listeners.push(listener as (event: MessageEvent<ResponseMessage>) => void);
    },
    terminate: () => { stopped = true; },
  } as WorkerLike;
}

async function waitFor(check: () => boolean, timeoutMs = 10_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > until) throw new Error('Timed out waiting for index state');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('book search index with the real PDF worker', () => {
  it('builds the index from a real PDF, detects headings and running text, persists to disk, reloads without worker calls, rebuilds when corrupt, and removes on forget', async () => {
    const bytes = await makeTestPdf(10);
    const hash = sha256(bytes);
    const log: string[] = [];
    const client = new PdfWorkerClient(() => realWorker(log));
    const opened = await client.call({ method: 'open', file: bytes.slice().buffer, sampleText: false }, { lane: 'control' });
    expect(opened.kind).toBe('opened');

    const disk = memoryAdapter();
    const store = new BookStore(disk, PLUGIN_DIR);
    const index = new BookSearchIndex({
      sha256: hash,
      pageCount: 10,
      mayExtract: true,
      files: store.searchIndexes,
      indexPages: indexWith(client),
    });

    const release = index.retain();
    await waitFor(() => index.getProgress().phase === 'ready');
    expect(index.getProgress()).toEqual({ phase: 'ready', indexed: 10, total: 10, share: 1 });

    // Headings detected from 18 pt bold titles, and rare word found on the last page with box geometry.
    const headingRes = searchIndexedPages(index.indexedPages, parseSearchQuery('emberwatch'), []);
    expect(headingRes.headings).toHaveLength(10);
    expect(headingRes.headings[0]?.title).toBe('Chapter 1 Emberwatch');

    const rareRes = searchIndexedPages(index.indexedPages, parseSearchQuery('obsidian sundial'), []);
    expect(rareRes.textPages.map((group) => [group.page, group.proximity])).toEqual([[9, 'same-line']]);
    expect(rareRes.textPages[0]?.hits[0]?.place.rects.length).toBeGreaterThan(0);

    // Wait for background disk write to land.
    const cachePath = store.searchIndexes.path(hash);
    await waitFor(() => disk.files.has(cachePath));

    // Reopening on the same disk loads from cache with zero worker `index-pages` calls.
    const workerCallsBefore = log.filter((item) => item.startsWith('index-pages')).length;
    const second = new BookSearchIndex({
      sha256: hash,
      pageCount: 10,
      mayExtract: true,
      files: store.searchIndexes,
      indexPages: indexWith(client),
    });
    const releaseSecond = second.retain();
    await waitFor(() => second.getProgress().phase === 'ready');
    expect(log.filter((item) => item.startsWith('index-pages')).length).toBe(workerCallsBefore);
    expect(searchIndexedPages(second.indexedPages, parseSearchQuery('obsidian sundial'), []).textCount).toBe(1);

    // A newer/unknown schema version forces a clean rebuild and overwrites the old file.
    const saved = disk.files.get(cachePath) ?? '';
    disk.files.set(cachePath, saved.replace('"version":1', '"version":999'));
    const third = new BookSearchIndex({
      sha256: hash,
      pageCount: 10,
      mayExtract: true,
      files: store.searchIndexes,
      indexPages: indexWith(client),
    });
    const releaseThird = third.retain();
    await waitFor(() => third.getProgress().phase === 'ready');
    expect(log.filter((item) => item.startsWith('index-pages')).length).toBeGreaterThan(workerCallsBefore);
    await waitFor(() => disk.files.get(cachePath)?.includes('"version":1') === true);

    // Forgetting the book removes the persisted search index file.
    await store.forget(hash);
    expect(disk.files.has(cachePath)).toBe(false);

    release();
    releaseSecond();
    releaseThird();
    index.release();
    expect(index.indexedPages).toEqual([]);
    expect(index.getProgress().phase).toBe('idle');
    second.dispose();
    third.dispose();
    client.dispose();
  });

  it('yields to page renders queued while indexing and serves partial search results mid-build', async () => {
    const bytes = await makeTestPdf(24);
    const hash = sha256(bytes);
    const log: string[] = [];
    let paused = false;
    let resume: (() => void) | null = null;
    let index: BookSearchIndex | null = null;
    const gate = {
      pause: async (): Promise<void> => {
        if (!paused && (index?.getProgress().indexed ?? 0) > 0) {
          paused = true;
          await new Promise<void>((resolve) => { resume = resolve; });
        }
      },
    };
    const client = new PdfWorkerClient(() => realWorker(log, gate));
    await client.call({ method: 'open', file: bytes.slice().buffer, sampleText: false }, { lane: 'control' });

    index = new BookSearchIndex({
      sha256: hash,
      pageCount: 24,
      mayExtract: true,
      workerBudgetMs: 1,
      indexPages: indexWith(client),
    });

    const release = index.retain();
    // Wait until the sample probe committed partial pages and the streaming batch paused on our gate.
    await waitFor(() => resume !== null && (index?.getProgress().indexed ?? 0) > 0);
    const midProgress = index.getProgress();
    expect(midProgress.phase).toBe('indexing');
    expect(midProgress.share).toBeGreaterThan(0);
    expect(midProgress.share).toBeLessThan(1);

    // Search works during the build on the pages indexed so far.
    const partial = searchIndexedPages(index.indexedPages, parseSearchQuery('hollow bridge'), []);
    expect(partial.textCount).toBeGreaterThan(0);

    // Queue a competing index batch FIRST, then a page render while the worker is busy:
    // the render lane must overtake the queued index task and run ahead of it.
    const competingIndex = client.call({ method: 'index-pages', pages: [22], budgetMs: 1 }, { lane: 'index' });
    const renderPromise = client.call({ method: 'render', page: 0, rect: null, scale: 0.5 }, { lane: 'render' });
    const releaseGate = resume as (() => void) | null;
    releaseGate?.();
    await Promise.all([renderPromise, competingIndex]);
    await waitFor(() => index?.getProgress().phase === 'ready');

    const renderPos = log.indexOf('render:0');
    const competingPos = log.indexOf('index-pages:22');
    const lastIndexPos = log.findLastIndex((item) => item.startsWith('index-pages'));
    expect(renderPos).toBeGreaterThan(0);
    expect(competingPos).toBeGreaterThan(renderPos);
    expect(renderPos).toBeLessThan(lastIndexPos);

    // After completion, the rare word on the final page is found too.
    const complete = searchIndexedPages(index.indexedPages, parseSearchQuery('obsidian sundial'), []);
    expect(complete.textPages.map((group) => group.page)).toEqual([23]);

    release();
    index.dispose();
    client.dispose();
  });

  it('marks a scanned PDF without text as scanned without indexing every page', async () => {
    const bytes = await makeTestPdf(30, true);
    const hash = sha256(bytes);
    const askedPages: number[] = [];
    const client = new PdfWorkerClient(() => realWorker([]));
    await client.call({ method: 'open', file: bytes.slice().buffer, sampleText: false }, { lane: 'control' });

    const index = new BookSearchIndex({
      sha256: hash,
      pageCount: 30,
      mayExtract: true,
      indexPages: (pages, signal, budgetMs) => {
        askedPages.push(...pages);
        return indexWith(client)(pages, signal, budgetMs);
      },
    });
    const release = index.retain();
    await waitFor(() => index.getProgress().phase === 'scanned');
    expect(index.getProgress().share).toBe(1);
    expect(new Set(askedPages).size).toBeLessThanOrEqual(20);

    release();
    index.dispose();
    client.dispose();
  });
});
