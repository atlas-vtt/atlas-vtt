import { beforeAll, describe, expect, it, vi } from 'vitest';
import { openPdfDocument, type PdfDocument, type PdfWorkers } from '../../src/book/pdfDocument';
import { coverOfPdf } from '../../src/library/covers';
import type { PdfDocInfo } from '../../src/source/pdfTypes';
import { PdfWorkerClient, type WorkerLike } from '../../src/worker/PdfWorkerClient';
import type { RequestMessage, ResponseMessage } from '../../src/worker/protocol';
import { fakeClient, scanInfo, TEXTS, type FakeClient } from '../scanJob/scanJobFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('ImageData', class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  vi.stubGlobal('OffscreenCanvas', class {
    getContext(): object {
      return { putImageData: () => undefined, drawImage: () => undefined };
    }

    convertToBlob(): Promise<Blob> {
      return Promise.resolve(new Blob(['png']));
    }
  });
});

/** Workers that open every file as `opened`, each kept with what it was asked, and the ones let go. */
function workersFor(opened: PdfDocInfo): PdfWorkers & { readonly made: FakeClient[]; readonly released: PdfWorkerClient[] } {
  const made: FakeClient[] = [];
  const released: PdfWorkerClient[] = [];
  return {
    made,
    released,
    create: () => {
      const fake = fakeClient(opened);
      made.push(fake);
      return fake.client;
    },
    release: (client) => void released.push(client),
  };
}

async function documentOf(workers: PdfWorkers): Promise<PdfDocument> {
  const opening = await openPdfDocument({ workers, file: () => Promise.resolve(new ArrayBuffer(4)), unchanged: () => true, missingFile: TEXTS.missingFile });
  if (opening?.kind !== 'opened') throw new Error('The PDF did not open.');
  return opening.document;
}

const signal = (): AbortSignal => new AbortController().signal;

describe('a book\'s PDF document', () => {
  it('draws a page region once and keeps it, lets its worker go while it rests, and opens the PDF again for the next picture', async () => {
    const workers = workersFor(scanInfo(8));
    const document = await documentOf(workers);
    await document.pageImage(1, [0, 0, 10, 10], 2, signal());
    await document.pageImage(1, [0, 0, 10, 10], 2, signal());
    expect(document.cachedPageImage(1, [0, 0, 10, 10], 2)).not.toBeNull();
    expect(workers.made[0]?.requests).toEqual(['open', 'render']);

    document.rest();
    expect([workers.released, document.cachedPageImage(1, [0, 0, 10, 10], 2)]).toEqual([[workers.made[0]?.client], null]);
    await document.picture(1, [0, 0, 10, 10]);
    expect(workers.made[1]?.requests).toEqual(['open', 'render']);
    document.close();
    expect(workers.released).toEqual(workers.made.map((fake) => fake.client));
    await expect(document.pageText(0)).rejects.toThrow(TEXTS.missingFile);
  });

  it('reads its pages with more workers that draw them, lets those go once the reading is done, and keeps its own', async () => {
    const workers = workersFor(scanInfo(8));
    const document = await documentOf(workers);
    const count = await document.readPages(signal(), 2, async (pages) => {
      await Promise.all([0, 1, 2].map((page) => pages.renderGray(page, 10)));
      return pages.pageCount();
    });
    expect(count).toBe(8);
    expect(workers.made.map((fake) => fake.requests.filter((method) => method === 'scan-gray').length)).toEqual([1, 1, 1]);
    expect(workers.released).toEqual(workers.made.slice(1).map((fake) => fake.client));
  });

  it('dispatches visible pageImage, then readerPage, then off-screen preload pageImage', async () => {
    const received: RequestMessage[] = [];
    const listeners: ((event: MessageEvent<ResponseMessage>) => void)[] = [];
    const worker: WorkerLike = {
      postMessage: (msg) => void received.push(msg),
      addEventListener: (type, fn) => { if (type === 'message') listeners.push(fn as (event: MessageEvent<ResponseMessage>) => void); },
      terminate: () => undefined,
    };
    const reply = (id: number, result: Extract<ResponseMessage, { ok: true }>['result']): void => {
      for (const fn of listeners) fn(new MessageEvent('message', { data: { id, ok: true, result } }));
    };
    const client = new PdfWorkerClient(() => worker);
    const workers: PdfWorkers = { create: () => client, release: () => client.dispose() };
    const opening = openPdfDocument({ workers, file: () => Promise.resolve(new ArrayBuffer(4)), unchanged: () => true, missingFile: TEXTS.missingFile });
    await vi.waitFor(() => expect(received).toHaveLength(1));
    reply(received[0]!.id, { kind: 'opened', info: scanInfo(6) });
    const res = await opening;
    if (res?.kind !== 'opened') throw new Error('The PDF did not open.');
    const doc = res.document;

    const text = doc.readerPage(0);
    const visible = doc.pageImage(0, null, 1, signal());
    const preload = doc.pageImage(1, null, 1, signal());
    await vi.waitFor(() => expect(received).toHaveLength(2));
    expect(received[1]?.request).toMatchObject({ method: 'render', page: 0 });
    reply(received[1]!.id, { width: 10, height: 10, bitmap: null, rgba: new Uint8ClampedArray(400) });
    await vi.waitFor(() => expect(received).toHaveLength(3));
    expect(received[2]?.request).toMatchObject({ method: 'reader-page', page: 0 });
    reply(received[2]!.id, { lines: [], links: [], toPage: null });
    await vi.waitFor(() => expect(received).toHaveLength(4));
    expect(received[3]?.request).toMatchObject({ method: 'render', page: 1 });
    reply(received[3]!.id, { width: 10, height: 10, bitmap: null, rgba: new Uint8ClampedArray(400) });
    await Promise.all([text, visible, preload]);
    doc.close();
  });

  it('promotes a queued preload page render ahead of reader text when that page becomes visible', async () => {
    const received: RequestMessage[] = [];
    const listeners: ((event: MessageEvent<ResponseMessage>) => void)[] = [];
    const worker: WorkerLike = {
      postMessage: (msg) => void received.push(msg),
      addEventListener: (type, fn) => { if (type === 'message') listeners.push(fn as (event: MessageEvent<ResponseMessage>) => void); },
      terminate: () => undefined,
    };
    const reply = (id: number, result: Extract<ResponseMessage, { ok: true }>['result']): void => {
      for (const fn of listeners) fn(new MessageEvent('message', { data: { id, ok: true, result } }));
    };
    const client = new PdfWorkerClient(() => worker);
    const workers: PdfWorkers = { create: () => client, release: () => client.dispose() };
    const opening = openPdfDocument({ workers, file: () => Promise.resolve(new ArrayBuffer(4)), unchanged: () => true, missingFile: TEXTS.missingFile });
    await vi.waitFor(() => expect(received).toHaveLength(1));
    reply(received[0]!.id, { kind: 'opened', info: scanInfo(6) });
    const res = await opening;
    if (res?.kind !== 'opened') throw new Error('The PDF did not open.');
    const doc = res.document;

    // Commit 1: page 0 is visible (in-flight), page 1 is preloaded (queued in preload), plus reader-page(0) in text.
    const text0 = doc.readerPage(0);
    const vis0 = doc.pageImage(0, null, 1, signal());
    const pre1 = doc.pageImage(1, null, 1, signal());
    await vi.waitFor(() => expect(received).toHaveLength(2));
    expect(received[1]?.request).toMatchObject({ method: 'render', page: 0 });
    // Flush microtasks so readerPage(0) and preload(1) are both queued behind render(0).
    await Promise.resolve();
    await Promise.resolve();

    // Commit 2: user jumps to page 1 while page 0 is still rendering -> page 1 promotes ahead of reader-page(0)!
    const text1 = doc.readerPage(1);
    const vis1 = doc.pageImage(1, null, 1, signal());
    reply(received[1]!.id, { width: 10, height: 10, bitmap: null, rgba: new Uint8ClampedArray(400) });
    await vi.waitFor(() => expect(received).toHaveLength(3));
    expect(received[2]?.request).toMatchObject({ method: 'render', page: 1 });
    reply(received[2]!.id, { width: 10, height: 10, bitmap: null, rgba: new Uint8ClampedArray(400) });
    await vi.waitFor(() => expect(received).toHaveLength(4));
    expect(received[3]?.request).toMatchObject({ method: 'reader-page', page: 0 });
    reply(received[3]!.id, { lines: [], links: [], toPage: null });
    await vi.waitFor(() => expect(received).toHaveLength(5));
    expect(received[4]?.request).toMatchObject({ method: 'reader-page', page: 1 });
    reply(received[4]!.id, { lines: [], links: [], toPage: null });
    await Promise.all([text0, vis0, pre1, text1, vis1]);
    doc.close();
  });

  it('promotes a preload to render lane even when promoted before the worker finishes reopening', async () => {
    const received: RequestMessage[] = [];
    const listeners: ((event: MessageEvent<ResponseMessage>) => void)[] = [];
    const worker: WorkerLike = {
      postMessage: (msg) => void received.push(msg),
      addEventListener: (type, fn) => { if (type === 'message') listeners.push(fn as (event: MessageEvent<ResponseMessage>) => void); },
      terminate: () => undefined,
    };
    const reply = (id: number, result: Extract<ResponseMessage, { ok: true }>['result']): void => {
      for (const fn of listeners) fn(new MessageEvent('message', { data: { id, ok: true, result } }));
    };
    const workers: PdfWorkers = {
      create: () => new PdfWorkerClient(() => worker),
      release: (client) => client.dispose(),
    };
    let reopenGate: ((buf: ArrayBuffer) => void) | null = null;
    let opens = 0;
    const opening = openPdfDocument({
      workers,
      file: () => (++opens === 1 ? Promise.resolve(new ArrayBuffer(4)) : new Promise<ArrayBuffer>((resolve) => { reopenGate = resolve; })),
      unchanged: () => true,
      missingFile: TEXTS.missingFile,
    });
    await vi.waitFor(() => expect(received).toHaveLength(1));
    reply(received[0]!.id, { kind: 'opened', info: scanInfo(6) });
    const res = await opening;
    if (res?.kind !== 'opened') throw new Error('The PDF did not open.');
    const doc = res.document;

    // Rest the document so the next request must reopen the worker asynchronously.
    doc.rest();
    received.length = 0;

    // Start page 0 visible (marking visiblePages = {0}) and page 1 as a preload while reopen is still pending.
    const text0 = doc.readerPage(0);
    const pre1 = doc.pageImage(1, null, 1, signal());
    await vi.waitFor(() => expect(reopenGate).not.toBeNull());

    // User jumps to page 1 before the worker finishes reopening -> promotes page 1 while still awaiting held.opened().
    const text1 = doc.readerPage(1);
    const vis1 = doc.pageImage(1, null, 1, signal());

    reopenGate!(new ArrayBuffer(4));
    await vi.waitFor(() => expect(received).toHaveLength(1));
    expect(received[0]?.request.method).toBe('open');
    reply(received[0]!.id, { kind: 'opened', info: scanInfo(6) });

    // Promoted page 1 render must run in the render lane ahead of reader-page text tasks.
    await vi.waitFor(() => expect(received).toHaveLength(2));
    expect(received[1]?.request).toMatchObject({ method: 'render', page: 1 });
    reply(received[1]!.id, { width: 10, height: 10, bitmap: null, rgba: new Uint8ClampedArray(400) });
    await vi.waitFor(() => expect(received).toHaveLength(3));
    reply(received[2]!.id, { lines: [], links: [], toPage: null });
    await vi.waitFor(() => expect(received).toHaveLength(4));
    reply(received[3]!.id, { lines: [], links: [], toPage: null });
    await Promise.all([text0, pre1, text1, vis1]);
    doc.close();
  });
});

describe('a cover of a PDF no book holds open', () => {
  it('is page 1 of a document opened for it alone and closed after; another PDF is refused', async () => {
    const workers = workersFor({ ...scanInfo(3), sha256: 'c'.repeat(64) });
    expect((await coverOfPdf(workers, 'c'.repeat(64), new ArrayBuffer(4))).byteLength).toBeGreaterThan(0);
    expect(workers.made[0]?.requests).toEqual(['open', 'render']);
    await expect(coverOfPdf(workers, 'd'.repeat(64), new ArrayBuffer(4))).rejects.toThrow('another one');
    expect(workers.released).toEqual(workers.made.map((fake) => fake.client));
  });
});
