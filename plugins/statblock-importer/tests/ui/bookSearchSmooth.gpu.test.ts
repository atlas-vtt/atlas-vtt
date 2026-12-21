import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { BookSearchIndex } from '../../src/read/bookSearchIndex';
import { parseSearchQuery } from '../../src/read/searchQuery';
import { runSlicedSearch } from '../../src/read/slicedSearch';
import { BookStore } from '../../src/store/bookStore';
import { WorkerPool } from '../../src/worker/workerPool';
import { memoryAdapter } from '../scanJob/scanFixtures';
import { compiledMupdf } from '../support/mupdfWasm';

/**
 * Browser smoothness test in real headless Chromium with the real MuPDF Web Worker:
 * builds a 200-page PDF's search index off the main thread, reloads it from cached storage,
 * and runs searches across all 7,200 lines (including a stopword matching every line),
 * asserting via PerformanceObserver (`long-animation-frame` / `longtask`) and main-thread
 * callback/slice timing that no task from indexing, hydration, or search exceeds 16 ms.
 */

const PAGES = 200;
const LINES_PER_PAGE = 36;
const WORDS = ['amber', 'lantern', 'hollow', 'ridge', 'cinder', 'river', 'stone', 'bridge', 'willow', 'thorn'];

async function makeLargeTestPdf(pageCount: number): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const body = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let p = 0; p < pageCount; p++) {
    const pdfPage = doc.addPage([612, 792]);
    pdfPage.drawText(`Section ${p + 1} ${WORDS[p % WORDS.length]}watch`, { x: 54, y: 740, size: 18, font: bold });
    for (let line = 0; line < LINES_PER_PAGE; line++) {
      const text = p === pageCount - 1 && line === 20
        ? 'The unique starlight astrolabe rests in the tower vault.'
        : `The ${WORDS[(p + line) % WORDS.length]} traveller walked across the stone bridge by lantern light line ${line + 1}.`;
      pdfPage.drawText(text, { x: 54, y: 705 - line * 17, size: 10, font: body });
    }
    pdfPage.drawText(String(p + 1), { x: 540, y: 30, size: 10, font: body });
  }
  return (await doc.save()).slice().buffer;
}

interface MainThreadProbe {
  readonly longFrames: number[];
  readonly longTasks: number[];
  readonly stop: () => void;
}

function observeMainThread(): MainThreadProbe {
  const longFrames: number[] = [];
  const longTasks: number[] = [];
  const observers: PerformanceObserver[] = [];
  const supported = PerformanceObserver.supportedEntryTypes ?? [];
  if (supported.includes('long-animation-frame')) {
    const loaf = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) longFrames.push(entry.duration);
    });
    loaf.observe({ type: 'long-animation-frame', buffered: false });
    observers.push(loaf);
  }
  if (supported.includes('longtask')) {
    const lt = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) longTasks.push(entry.duration);
    });
    lt.observe({ type: 'longtask', buffered: false });
    observers.push(lt);
  }
  return {
    longFrames,
    longTasks,
    stop: () => {
      for (const observer of observers) observer.disconnect();
    },
  };
}

function waitReady(index: BookSearchIndex): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error('Index timed out')), 45_000);
    const check = (): void => {
      if (index.getProgress().phase === 'ready') {
        window.clearTimeout(timeout);
        resolve();
      }
    };
    index.subscribe(check);
    check();
  });
}

let pool: WorkerPool | null = null;
let pdfBytes: ArrayBuffer | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  const wasm = await compiledMupdf();
  pool = new WorkerPool({
    makeWorker: () => new Worker(new URL('../support/browserPdfWorker.ts', import.meta.url), { type: 'module', name: 'book-search-smooth-test' }),
    compileWasm: () => Promise.resolve(wasm),
  });
  pdfBytes = await makeLargeTestPdf(PAGES);
}, 120_000);

afterEach(() => {
  document.body.replaceChildren();
});

describe('book search main-thread smoothness in Chromium', () => {
  it('builds the 200-page index off the main thread, hydrates from disk, and searches with no main-thread task over 16 ms', async () => {
    if (!pool || !pdfBytes) throw new Error('test setup failed');
    const client = pool.create();
    const opened = await client.call({ method: 'open', file: pdfBytes.slice(0), sampleText: false }, { lane: 'control' });
    expect(opened.kind).toBe('opened');
    if (opened.kind !== 'opened') return;

    await new Promise((resolve) => window.setTimeout(resolve, 100));

    const disk = memoryAdapter();
    const store = new BookStore(disk, '.obsidian/plugins/asi');

    // Measure main-thread tasks during background build via LoAF/longtask observers and
    // MessageChannel macrotask spans covering each worker reply + commitPage + notify.
    const buildProbe = observeMainThread();
    let maxBuildTaskMs = 0;
    const index = new BookSearchIndex({
      sha256: opened.info.sha256,
      pageCount: opened.info.pageCount,
      mayExtract: true,
      files: store.searchIndexes,
      indexPages: async (pages, signal, budgetMs) => {
        const reply = await client.call({ method: 'index-pages', pages, ...(budgetMs !== undefined ? { budgetMs } : {}) }, { lane: 'index', signal });
        const start = performance.now();
        const ch = new MessageChannel();
        ch.port1.onmessage = () => {
          maxBuildTaskMs = Math.max(maxBuildTaskMs, performance.now() - start);
          ch.port1.close();
          ch.port2.close();
        };
        ch.port2.postMessage(null);
        return reply;
      },
    });
    const release = index.retain();
    await waitReady(index);
    for (let tries = 0; tries < 50 && !disk.files.has(store.searchIndexes.path(opened.info.sha256)); tries++) {
      await new Promise((resolve) => window.setTimeout(resolve, 10));
    }
    await new Promise((resolve) => window.setTimeout(resolve, 60));
    buildProbe.stop();

    // Measure main-thread smoothness during cached disk reload + sliced hydration.
    const hydrateProbe = observeMainThread();
    let hydrateReadMs = 0;
    const timedFiles = {
      read: async (sha: string, count: number) => {
        const t0 = performance.now();
        const data = await store.searchIndexes.read(sha, count);
        hydrateReadMs = performance.now() - t0;
        return data;
      },
      write: store.searchIndexes.write.bind(store.searchIndexes),
      remove: store.searchIndexes.remove.bind(store.searchIndexes),
    };
    const reloaded = new BookSearchIndex({
      sha256: opened.info.sha256,
      pageCount: opened.info.pageCount,
      mayExtract: true,
      files: timedFiles,
      indexPages: (pages, signal, budgetMs) => client.call({ method: 'index-pages', pages, ...(budgetMs !== undefined ? { budgetMs } : {}) }, { lane: 'index', signal }),
    });
    const releaseReloaded = reloaded.retain();
    await waitReady(reloaded);
    await new Promise((resolve) => window.setTimeout(resolve, 60));
    hydrateProbe.stop();

    // Measure main-thread smoothness during searches including a stopword matching all 7,200 lines.
    const searchProbe = observeMainThread();
    let maxSearchSliceMs = 0;
    let totalSlices = 0;
    const searchQueries = ['amberwatch', 'the', 'stone bridge', 'starlight astrolabe', 'xyzzyquux'];
    const results: Record<string, { readonly ms: number; readonly count: number }> = {};
    for (const query of searchQueries) {
      const start = performance.now();
      const found = await runSlicedSearch(
        reloaded.indexedPages,
        parseSearchQuery(query),
        [],
        new AbortController().signal,
        undefined,
        (sliceMs) => {
          totalSlices++;
          maxSearchSliceMs = Math.max(maxSearchSliceMs, sliceMs);
        },
      );
      const elapsed = performance.now() - start;
      expect(found).not.toBeNull();
      results[query] = { ms: elapsed, count: (found?.headings.length ?? 0) + (found?.textCount ?? 0) };
    }
    await new Promise((resolve) => window.setTimeout(resolve, 60));
    searchProbe.stop();

    release();
    releaseReloaded();
    index.dispose();
    reloaded.dispose();
    pool.release(client);

    expect(results['amberwatch']?.count).toBeGreaterThan(0);
    expect(results['the']?.count).toBe(PAGES * LINES_PER_PAGE);
    expect(results['starlight astrolabe']?.count).toBe(1);
    expect(results['xyzzyquux']?.count).toBe(0);

    for (const query of searchQueries) {
      expect(results[query]?.ms ?? 999).toBeLessThan(150);
    }
    expect(totalSlices).toBeGreaterThan(searchQueries.length);
    expect(maxBuildTaskMs).toBeLessThan(16);
    expect(hydrateReadMs).toBeLessThan(16);
    expect(maxSearchSliceMs).toBeLessThanOrEqual(16);
    expect(buildProbe.longFrames).toEqual([]);
    expect(buildProbe.longTasks).toEqual([]);
    expect(hydrateProbe.longFrames).toEqual([]);
    expect(hydrateProbe.longTasks).toEqual([]);
    expect(searchProbe.longFrames).toEqual([]);
    expect(searchProbe.longTasks).toEqual([]);
  });
});
