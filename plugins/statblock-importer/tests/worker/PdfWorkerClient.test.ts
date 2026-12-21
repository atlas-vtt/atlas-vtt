import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openBytes } from '../../src/worker/openBytes';
import { PdfWorkerClient, type WorkerLike } from '../../src/worker/PdfWorkerClient';
import { BOOK_HANG_MS, HANG_MS, WorkerTaskError, type RequestMessage, type ResponseMessage, type WorkerProgress } from '../../src/worker/protocol';
import { TaskQueue } from '../../src/worker/taskQueue';

class FakeWorker implements WorkerLike {
  readonly received: RequestMessage[] = [];
  readonly transferred: Transferable[][] = [];
  terminated = false;
  /** Refuses to take bytes over, as a browser does with an ArrayBuffer that cannot be detached. */
  refusesTransfer = false;
  private readonly onMessage: ((event: MessageEvent<ResponseMessage>) => void)[] = [];
  private readonly onError: ((event: ErrorEvent) => void)[] = [];

  postMessage(message: RequestMessage, options?: StructuredSerializeOptions): void {
    if (this.refusesTransfer && options?.transfer?.length) throw new DOMException('The ArrayBuffer cannot be detached.', 'DataCloneError');
    this.received.push(message);
    if (options?.transfer?.length) this.transferred.push(options.transfer);
  }

  addEventListener(type: 'message' | 'error', listener: ((event: MessageEvent<ResponseMessage>) => void) & ((event: ErrorEvent) => void)): void {
    if (type === 'message') this.onMessage.push(listener);
    else this.onError.push(listener);
  }

  terminate(): void {
    this.terminated = true;
  }

  answer(id: number, result: Extract<ResponseMessage, { ok: true }>['result']): void {
    for (const listener of this.onMessage) listener(new MessageEvent('message', { data: { id, ok: true, result } }));
  }

  failMessage(id: number, kind: Extract<ResponseMessage, { ok: false }>['kind'], message: string): void {
    for (const listener of this.onMessage) listener(new MessageEvent('message', { data: { id, ok: false, kind, message } }));
  }

  step(id: number, progress: WorkerProgress, hangMs: number): void {
    for (const listener of this.onMessage) listener(new MessageEvent('message', { data: { id, progress, hangMs } }));
  }

  read(id: number, read: number, total: number): void {
    for (const listener of this.onMessage) listener(new MessageEvent('message', { data: { id, read, total } }));
  }

  start(id: number): void {
    for (const listener of this.onMessage) listener(new MessageEvent('message', { data: { id, started: true } }));
  }

  crash(): void {
    for (const listener of this.onError) listener(new Event('error') as ErrorEvent);
  }
}

function setup(): { client: PdfWorkerClient; workers: FakeWorker[] } {
  const workers: FakeWorker[] = [];
  const client = new PdfWorkerClient(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  return { client, workers };
}

const methods = (worker: FakeWorker | undefined): string[] => worker?.received.map((message) => `${message.request.method}${'page' in message.request ? message.request.page : ''}`) ?? [];

async function rejection(promise: Promise<unknown>): Promise<WorkerTaskError> {
  try {
    await promise;
  } catch (error: unknown) {
    if (error instanceof WorkerTaskError) return error;
  }
  throw new Error('expected a WorkerTaskError');
}

describe('PdfWorkerClient', () => {
  beforeEach(() => {
    vi.stubGlobal('window', globalThis);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('runs one task at a time, renders before analysis', async () => {
    const { client, workers } = setup();
    const first = client.call({ method: 'scan-layer', page: 0 });
    void client.call({ method: 'scan-layer', page: 1 });
    void client.call({ method: 'render', page: 5, rect: null, scale: 1 }, { lane: 'render' });
    expect(methods(workers[0])).toEqual(['scan-layer0']);
    workers[0]?.answer(1, []);
    await first;
    expect(methods(workers[0])).toEqual(['scan-layer0', 'render5']);
  });

  it('takes a cancelled task out before it runs', async () => {
    const { client, workers } = setup();
    void client.call({ method: 'scan-layer', page: 0 });
    const controller = new AbortController();
    const waiting = rejection(client.call({ method: 'scan-layer', page: 1 }, { signal: controller.signal }));
    controller.abort();
    expect((await waiting).kind).toBe('aborted');
    workers[0]?.answer(1, []);
    await vi.advanceTimersByTimeAsync(0);
    expect(methods(workers[0])).toEqual(['scan-layer0']);
  });

  it('skips a page that hangs, restarts the worker and opens the document again', async () => {
    const { client, workers } = setup();
    const file = new Blob(['%PDF-']);
    const opening = client.call({ method: 'open', file });
    workers[0]?.answer(1, { kind: 'opened', info: {} as never });
    await opening;
    const hung = rejection(client.call({ method: 'scan-layer', page: 3 }));
    const next = client.call({ method: 'scan-layer', page: 4 });
    await vi.advanceTimersByTimeAsync(HANG_MS + 1);
    const error = await hung;
    expect(error.kind).toBe('hung');
    expect(error.message).toContain('Page 4');
    expect(workers[0]?.terminated).toBe(true);
    expect(methods(workers[1])).toEqual(['open']);
    workers[1]?.answer(workers[1].received[0]?.id ?? 0, { kind: 'opened', info: {} as never });
    await vi.advanceTimersByTimeAsync(0);
    expect(methods(workers[1])).toEqual(['open', 'scan-layer4']);
    workers[1]?.answer(workers[1].received[1]?.id ?? 0, []);
    await next;
    expect(client.restarts).toBe(1);
  });

  it('hands an opened PDF\'s bytes over, and reads them anew to open the document in a worker started again', async () => {
    const { client, workers } = setup();
    client.start();
    expect(workers).toHaveLength(1);
    let reads = 0;
    const read = (): Promise<ArrayBuffer> => Promise.resolve(new ArrayBuffer(++reads));
    const opening = openBytes(client, read, () => null);
    await vi.advanceTimersByTimeAsync(0);
    const sent = workers[0]?.received[0];
    expect(sent?.request.method === 'open' && sent.request.file).toBeInstanceOf(ArrayBuffer);
    expect(workers[0]?.transferred).toEqual([[sent?.request.method === 'open' ? sent.request.file : null]]);
    workers[0]?.answer(sent?.id ?? 0, { kind: 'opened', info: {} as never });
    await opening;
    const crashed = rejection(client.call({ method: 'scan-layer', page: 2 }));
    void client.call({ method: 'scan-layer', page: 3 });
    workers[0]?.crash();
    expect((await crashed).kind).toBe('crashed');
    await vi.advanceTimersByTimeAsync(0);
    const again = workers[1]?.received[0];
    expect([reads, methods(workers[1])]).toEqual([2, ['open']]);
    expect(again?.request.method === 'open' && again.request.file).toMatchObject({ byteLength: 2 });
    workers[1]?.answer(again?.id ?? 0, { kind: 'opened', info: {} as never });
    await vi.advanceTimersByTimeAsync(0);
    expect(methods(workers[1])).toEqual(['open', 'scan-layer3']);
  });

  it('copies bytes that cannot be handed over', async () => {
    const { client, workers } = setup();
    client.start();
    if (workers[0]) workers[0].refusesTransfer = true;
    void openBytes(client, () => Promise.resolve(new ArrayBuffer(8)), () => null);
    await vi.advanceTimersByTimeAsync(0);
    expect(methods(workers[0])).toEqual(['open']);
    expect(workers[0]?.transferred).toEqual([]);
  });

  it('reports a crashed worker and goes on with a new one', async () => {
    const { client, workers } = setup();
    const crashed = rejection(client.call({ method: 'scan-layer', page: 0 }));
    void client.call({ method: 'scan-layer', page: 1 });
    workers[0]?.crash();
    expect((await crashed).kind).toBe('crashed');
    expect(methods(workers[1])).toEqual(['scan-layer1']);
  });

  it('runs other tasks beside a task that reports its steps, and hears its steps', async () => {
    const { client, workers } = setup();
    const heard: WorkerProgress[] = [];
    const reading = client.call({ method: 'read-text', profiles: [], templates: [], skip: [] }, { onProgress: (step) => heard.push(step) });
    const layer = client.call({ method: 'scan-layer', page: 2 });
    void client.call({ method: 'read-text', profiles: [], templates: [], skip: [] }, { onProgress: () => undefined });
    void client.call({ method: 'render', page: 5, rect: null, scale: 1 }, { lane: 'render' });
    expect(methods(workers[0])).toEqual(['read-text', 'scan-layer2']);
    workers[0]?.step(1, { pass: 'summary', page: 0 }, HANG_MS);
    workers[0]?.answer(2, []);
    await layer;
    expect(methods(workers[0])).toEqual(['read-text', 'scan-layer2', 'render5']);
    workers[0]?.answer(4, { width: 1, height: 1, bitmap: null, rgba: null });
    workers[0]?.answer(1, { read: null, skipped: [] });
    expect(await reading).toEqual({ read: null, skipped: [] });
    expect(heard).toEqual([{ pass: 'summary', page: 0 }]);
    expect(methods(workers[0])).toEqual(['read-text', 'scan-layer2', 'render5', 'read-text']);
  });

  it('gives each step of a task the time the step asks for', async () => {
    const { client, workers } = setup();
    const reading = rejection(client.call({ method: 'read-text', profiles: [], templates: [], skip: [] }, { onProgress: () => undefined }));
    workers[0]?.step(1, { pass: 'book' }, BOOK_HANG_MS);
    await vi.advanceTimersByTimeAsync(HANG_MS + 1);
    expect(workers[0]?.terminated).toBe(false);
    workers[0]?.step(1, { pass: 'summary', page: 3 }, HANG_MS);
    await vi.advanceTimersByTimeAsync(HANG_MS - 1);
    expect(workers[0]?.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    expect((await reading).kind).toBe('hung');
    expect(workers[0]?.terminated).toBe(true);
  });

  it('starts the clock of a task beside a task that reports its steps only when the worker starts it', async () => {
    const { client, workers } = setup();
    void client.call({ method: 'read-text', profiles: [], templates: [], skip: [] }, { onProgress: () => undefined });
    const layer = client.call({ method: 'scan-layer', page: 1 });
    workers[0]?.step(1, { pass: 'book' }, BOOK_HANG_MS);
    await vi.advanceTimersByTimeAsync(HANG_MS * 3);
    expect(workers[0]?.terminated).toBe(false);
    workers[0]?.start(2);
    await vi.advanceTimersByTimeAsync(HANG_MS - 1);
    workers[0]?.answer(2, []);
    expect(await layer).toEqual([]);
    expect(workers[0]?.terminated).toBe(false);
  });

  it('tells a task that reports its steps that it was interrupted, not that it failed, when the task beside it hangs', async () => {
    const { client, workers } = setup();
    const reading = rejection(client.call({ method: 'read-text', profiles: [], templates: [], skip: [] }, { onProgress: () => undefined, hangMs: BOOK_HANG_MS }));
    const hung = rejection(client.call({ method: 'scan-layer', page: 1 }));
    workers[0]?.start(2);
    await vi.advanceTimersByTimeAsync(HANG_MS + 1);
    expect([(await hung).kind, (await reading).kind]).toEqual(['hung', 'interrupted']);
    expect(workers[0]?.terminated).toBe(true);
  });

  it('blames a crash on the task beside only once the worker has started it', async () => {
    const { client, workers } = setup();
    const first = rejection(client.call({ method: 'read-text', profiles: [], templates: [], skip: [] }, { onProgress: () => undefined }));
    const waiting = rejection(client.call({ method: 'scan-layer', page: 1 }));
    workers[0]?.crash();
    expect([(await first).kind, (await waiting).kind]).toEqual(['crashed', 'interrupted']);
    const second = rejection(client.call({ method: 'read-text', profiles: [], templates: [], skip: [] }, { onProgress: () => undefined }));
    const started = rejection(client.call({ method: 'scan-layer', page: 1 }));
    const id = workers[1]?.received[1]?.id ?? 0;
    workers[1]?.start(id);
    workers[1]?.crash();
    expect([(await started).kind, (await second).kind]).toEqual(['crashed', 'interrupted']);
  });

  it('rejects everything and terminates on dispose', async () => {
    const { client, workers } = setup();
    const running = rejection(client.call({ method: 'scan-layer', page: 0 }));
    const waiting = rejection(client.call({ method: 'scan-layer', page: 1 }));
    client.dispose();
    expect((await running).kind).toBe('disposed');
    expect((await waiting).kind).toBe('disposed');
    expect(workers[0]?.terminated).toBe(true);
    expect((await rejection(client.call({ method: 'scan-layer', page: 2 }))).kind).toBe('disposed');
  });

  it('tells an open how many bytes it hashed, and runs nothing beside it meanwhile', async () => {
    const { client, workers } = setup();
    const heard: [number, number][] = [];
    const opening = client.call({ method: 'open', file: { kind: 'path', path: '/vault/a.pdf' } }, { onRead: (read, total) => void heard.push([read, total]) });
    const page = client.call({ method: 'scan-layer', page: 0 });
    workers[0]?.read(1, 1, 3);
    workers[0]?.read(1, 3, 3);
    expect([heard, methods(workers[0])]).toEqual([[[1, 3], [3, 3]], ['open']]);
    workers[0]?.answer(1, { kind: 'opened', info: { sha256: 'a'.repeat(64) } as never });
    await opening;
    expect(methods(workers[0])).toEqual(['open', 'scan-layer0']);
    workers[0]?.answer(2, []);
    await page;
  });

  it('reopens from the current path on file-gone and refuses a replacement with another hash', async () => {
    const { client, workers } = setup();
    let currentPath = '/vault/a.pdf';
    const opening = openBytes(client, () => Promise.resolve({ kind: 'path', path: currentPath }), () => null);
    await vi.advanceTimersByTimeAsync(0);
    workers[0]?.answer(1, { kind: 'opened', info: { sha256: 'a'.repeat(64) } as never });
    await opening;

    // File moved to /vault/b.pdf: worker replies file-gone, client reopens new path and retries
    currentPath = '/vault/b.pdf';
    const layer = client.call({ method: 'scan-layer', page: 1 });
    workers[0]?.failMessage(2, 'file-gone', 'ENOENT');
    await vi.advanceTimersByTimeAsync(0);
    const reopenMsg = workers[0]?.received[2];
    expect(reopenMsg?.request).toMatchObject({ method: 'open', file: { kind: 'path', path: '/vault/b.pdf' } });
    workers[0]?.answer(reopenMsg?.id ?? 0, { kind: 'opened', info: { sha256: 'a'.repeat(64) } as never });
    await vi.advanceTimersByTimeAsync(0);
    const retryMsg = workers[0]?.received[3];
    expect(retryMsg?.request).toEqual({ method: 'scan-layer', page: 1 });
    workers[0]?.answer(retryMsg?.id ?? 0, []);
    expect(await layer).toEqual([]);

    // File replaced with a different PDF: client closes and rejects with file-gone
    const replaced = rejection(client.call({ method: 'scan-layer', page: 2 }));
    const reqId = workers[0]?.received[4]?.id ?? 0;
    workers[0]?.failMessage(reqId, 'file-gone', 'changed');
    await vi.advanceTimersByTimeAsync(0);
    const reopen2 = workers[0]?.received[5];
    workers[0]?.answer(reopen2?.id ?? 0, { kind: 'opened', info: { sha256: 'b'.repeat(64) } as never });
    await vi.advanceTimersByTimeAsync(0);
    expect((await replaced).kind).toBe('file-gone');
    expect(workers[0]?.received[6]?.request).toEqual({ method: 'close' });
  });

  it('interrupts a concurrent stepping task and restarts the worker before reopening on file-gone', async () => {
    const { client, workers } = setup();
    let currentPath = '/vault/a.pdf';
    const opening = openBytes(client, () => Promise.resolve({ kind: 'path', path: currentPath }), () => null);
    await vi.advanceTimersByTimeAsync(0);
    workers[0]?.answer(1, { kind: 'opened', info: { sha256: 'a'.repeat(64) } as never });
    await opening;

    const stepping = rejection(client.call({ method: 'read-text', profiles: [], templates: [], skip: [] }, { onProgress: () => undefined }));
    const running = client.call({ method: 'scan-layer', page: 1 });
    expect(methods(workers[0])).toEqual(['open', 'read-text', 'scan-layer1']);

    currentPath = '/vault/b.pdf';
    const scanId = workers[0]?.received[2]?.id ?? 0;
    workers[0]?.failMessage(scanId, 'file-gone', 'ENOENT');

    expect((await stepping).kind).toBe('interrupted');
    expect(workers[0]?.terminated).toBe(true);
    expect(workers[0]?.received).toHaveLength(3);

    await vi.advanceTimersByTimeAsync(0);
    expect(workers).toHaveLength(2);
    expect(workers[1]?.received[0]?.request).toMatchObject({ method: 'open', file: { kind: 'path', path: '/vault/b.pdf' } });
    workers[1]?.answer(workers[1].received[0]?.id ?? 0, { kind: 'opened', info: { sha256: 'a'.repeat(64) } as never });
    await vi.advanceTimersByTimeAsync(0);
    expect(workers[1]?.received[1]?.request).toEqual({ method: 'scan-layer', page: 1 });
    workers[1]?.answer(workers[1].received[1]?.id ?? 0, []);
    expect(await running).toEqual([]);
  });

  it('batches same-page region renders queued in the same tick into one render-regions request', async () => {
    const { client, workers } = setup();
    const a = client.call({ method: 'render', page: 4, rect: [0, 0, 50, 50], scale: 1 }, { lane: 'render' });
    const b = client.call({ method: 'render', page: 4, rect: [60, 0, 110, 50], scale: 1 }, { lane: 'render' });
    const c = client.call({ method: 'render', page: 5, rect: [0, 0, 50, 50], scale: 1 }, { lane: 'render' });
    await Promise.resolve();
    expect(methods(workers[0])).toEqual(['render-regions4']);
    const sent = workers[0]?.received[0];
    expect(sent?.request.method === 'render-regions' ? sent.request.regions : []).toHaveLength(2);
    const bmA = { width: 50, height: 50, bitmap: null, rgba: null };
    const bmB = { width: 51, height: 51, bitmap: null, rgba: null };
    const bmC = { width: 52, height: 52, bitmap: null, rgba: null };
    workers[0]?.answer(sent?.id ?? 0, [bmA, bmB]);
    expect(await Promise.all([a, b])).toEqual([bmA, bmB]);
    expect(methods(workers[0])).toEqual(['render-regions4', 'render5']);
    workers[0]?.answer(workers[0].received[1]?.id ?? 0, bmC);
    expect(await c).toEqual(bmC);
  });

  it('closes transferred ImageBitmaps that arrive after an in-flight render was aborted', async () => {
    const { client, workers } = setup();
    const controller = new AbortController();
    const pending = rejection(client.call({ method: 'render', page: 0, rect: null, scale: 1 }, { lane: 'render', signal: controller.signal }));
    expect(methods(workers[0])).toEqual(['render0']);
    controller.abort();
    expect((await pending).kind).toBe('aborted');
    const close = vi.fn();
    workers[0]?.answer(1, { width: 100, height: 100, bitmap: { width: 100, height: 100, close } as unknown as ImageBitmap, rgba: null });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('keeps picture-alone renders with draws out of plain render-regions batches', async () => {
    const { client, workers } = setup();
    const alone = client.call({ method: 'render', page: 2, rect: [0, 0, 50, 50], scale: 1, draws: [0] }, { lane: 'render' });
    const plain = client.call({ method: 'render', page: 2, rect: [60, 0, 110, 50], scale: 1 }, { lane: 'render' });
    await Promise.resolve();
    expect(methods(workers[0])).toEqual(['render2']);
    expect(workers[0]?.received[0]?.request).toMatchObject({ method: 'render', page: 2, draws: [0] });
    const bm = { width: 50, height: 50, bitmap: null, rgba: null };
    workers[0]?.answer(workers[0].received[0]?.id ?? 0, bm);
    expect(await alone).toEqual(bm);
    workers[0]?.answer(workers[0].received[1]?.id ?? 0, bm);
    expect(await plain).toEqual(bm);
  });

  it('promotes a queued preload render ahead of waiting text and index tasks', async () => {
    const { client, workers } = setup();
    const first = client.call({ method: 'index-pages', pages: [0] }, { lane: 'index' });
    const text = client.call({ method: 'reader-page', page: 1 }, { lane: 'text' });
    const pre = client.call({ method: 'render', page: 2, rect: null, scale: 1 }, { lane: 'preload' });
    expect(client.promote((req) => req.method === 'render' && req.page === 2, 'render')).toBe(true);
    workers[0]?.answer(1, { pages: [] });
    await first;
    expect(methods(workers[0])).toEqual(['index-pages', 'render2']);
    workers[0]?.answer(workers[0].received[1]?.id ?? 0, { width: 10, height: 10, bitmap: null, rgba: null });
    await pre;
    expect(methods(workers[0])).toEqual(['index-pages', 'render2', 'reader-page1']);
    workers[0]?.answer(workers[0].received[2]?.id ?? 0, { lines: [], links: [], toPage: null });
    await text;
  });
});

describe('TaskQueue', () => {
  it('serves control, then render, then text, then analysis, first in first out', () => {
    const queue = new TaskQueue<string>();
    queue.push('analysis', 'a1');
    queue.push('text', 't1');
    queue.push('render', 'r1');
    queue.push('analysis', 'a2');
    queue.push('control', 'c1');
    queue.unshift('control', 'c0');
    expect(queue.remove('a2')).toBe(true);
    expect([queue.shift(), queue.shift(), queue.shift(), queue.shift(), queue.shift(), queue.shift()]).toEqual(['c0', 'c1', 'r1', 't1', 'a1', undefined]);
    queue.push('render', 'r2');
    expect(queue.drain()).toEqual(['r2']);
    expect(queue.size).toBe(0);
  });

  it('promotes tasks from lower lanes into a higher lane without demoting higher lanes', () => {
    const queue = new TaskQueue<string>();
    queue.push('control', 'c1');
    queue.push('text', 't1');
    queue.push('preload', 'p1');
    queue.push('index', 'i1');
    expect(queue.promote((item) => item === 'c1', 'render')).toBe(false);
    expect(queue.promote((item) => item === 'p1', 'render')).toBe(true);
    expect([queue.shift(), queue.shift(), queue.shift(), queue.shift()]).toEqual(['c1', 'p1', 't1', 'i1']);
  });
});
