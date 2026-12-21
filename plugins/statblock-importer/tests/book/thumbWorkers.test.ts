// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PdfDocInfo } from '../../src/source/pdfTypes';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import { WorkerTaskError, type PageBitmap, type WorkerRequest } from '../../src/worker/protocol';
import { ThumbWorkerPool } from '../../src/book/thumbWorkers';

interface FakeHelper {
  readonly id: number;
  readonly client: PdfWorkerClient;
  readonly rendered: number[];
  readonly pending: { readonly page: number; readonly resolve: () => void; readonly fail: (error: unknown) => void }[];
  released: boolean;
}

const INFO: PdfDocInfo = {
  sha256: 'abc123',
  byteLength: 100,
  pageCount: 20,
  pages: Array.from({ length: 20 }, () => ({ width: 612, height: 792, mediaBox: [0, 0, 612, 792] as const })),
  outline: [],
  encryption: null,
  mayExtract: true,
  textCoverage: { sampled: [], withText: [], kind: 'all', scanned: [] },
  title: 'Test',
};

const bitmap = (page: number): PageBitmap => ({ width: 100 + page, height: 150, bitmap: null, rgba: new Uint8ClampedArray(16) });
const flushMicrotasks = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

function createWorkers(openDelay?: () => Promise<void>) {
  const helpers: FakeHelper[] = [];
  const workers = {
    create: (): PdfWorkerClient => {
      const id = helpers.length + 1;
      const rendered: number[] = [];
      const pending: FakeHelper['pending'] = [];
      const client = {
        call: (request: WorkerRequest) => {
          if (request.method === 'open') {
            return (openDelay ? openDelay() : Promise.resolve()).then(() => ({ kind: 'opened' as const, info: INFO }));
          }
          if (request.method === 'render') {
            rendered.push(request.page);
            return new Promise<PageBitmap>((resolve, reject) => {
              pending.push({ page: request.page, resolve: () => resolve(bitmap(request.page)), fail: reject });
            });
          }
          return Promise.resolve({ wasmBytes: 0 });
        },
      } as unknown as PdfWorkerClient;
      const entry: FakeHelper = { id, client, rendered, pending, released: false };
      helpers.push(entry);
      return client;
    },
    release: (client: PdfWorkerClient): void => {
      const found = helpers.find((h) => h.client === client);
      if (found) found.released = true;
    },
  };
  return { workers, helpers };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ThumbWorkerPool', () => {
  it('opens helper workers on retain, stripes renders across idle helpers before primary, and releases on unmount', async () => {
    const { workers, helpers } = createWorkers();
    const primaryRendered: number[] = [];
    const pool = new ThumbWorkerPool({
      file: () => Promise.resolve(new Blob(['pdf'])),
      known: () => INFO,
      workers,
      layers: () => ({}),
      helperCount: 2,
      idleMs: 5000,
      renderPrimary: (page) => {
        primaryRendered.push(page);
        return Promise.resolve(bitmap(page));
      },
    });
    expect(pool.concurrency()).toBe(1);
    const release = pool.retain();
    expect(pool.concurrency()).toBe(3);
    await flushMicrotasks();
    expect(helpers).toHaveLength(2);
    expect(helpers.every((h) => !h.released)).toBe(true);

    // Three concurrent renders go to helper 1, helper 2, and primary (preferring idle helpers first).
    const signal = new AbortController().signal;
    const p1 = pool.render(1, 0.5, signal);
    const p2 = pool.render(2, 0.5, signal);
    const p3 = pool.render(3, 0.5, signal);
    expect(helpers[0]?.rendered).toEqual([1]);
    expect(helpers[1]?.rendered).toEqual([2]);
    expect(primaryRendered).toEqual([3]);

    helpers[0]?.pending[0]?.resolve();
    helpers[1]?.pending[0]?.resolve();
    expect((await Promise.all([p1, p2, p3])).map((b) => b.width)).toEqual([101, 102, 103]);

    // Unmounting releases all helper workers immediately.
    release();
    expect(helpers.every((h) => h.released)).toBe(true);
    expect(pool.concurrency()).toBe(1);
  });

  it('releases helpers automatically after idleMs and reopens them on the next render while retained', async () => {
    const { workers, helpers } = createWorkers();
    const pool = new ThumbWorkerPool({
      file: () => Promise.resolve(new Blob(['pdf'])),
      known: () => INFO,
      workers,
      layers: () => ({}),
      helperCount: 1,
      idleMs: 1000,
      renderPrimary: (page) => Promise.resolve(bitmap(page)),
    });
    const release = pool.retain();
    await flushMicrotasks();
    expect(helpers).toHaveLength(1);
    expect(helpers[0]?.released).toBe(false);

    vi.advanceTimersByTime(1000);
    expect(helpers[0]?.released).toBe(true);

    // Next render while still retained triggers reopening a fresh helper.
    await pool.render(4, 0.5, new AbortController().signal);
    await flushMicrotasks();
    expect(helpers).toHaveLength(2);
    expect(helpers[1]?.released).toBe(false);

    release();
    expect(helpers[1]?.released).toBe(true);
  });

  it('releases helpers that finish opening after close() or invalidate() (no worker leaks)', async () => {
    const finishers: (() => void)[] = [];
    const { workers, helpers } = createWorkers(() => new Promise<void>((r) => { finishers.push(r); }));
    const pool = new ThumbWorkerPool({
      file: () => Promise.resolve(new Blob(['pdf'])),
      known: () => INFO,
      workers,
      layers: () => ({}),
      helperCount: 2,
      renderPrimary: (page) => Promise.resolve(bitmap(page)),
    });
    pool.retain();
    await flushMicrotasks();
    expect(helpers).toHaveLength(2);
    pool.close();
    for (const finish of finishers) finish();
    await flushMicrotasks();
    expect(helpers.every((h) => h.released)).toBe(true);
  });

  it('drops a broken helper on file-gone and falls back to primary worker', async () => {
    const { workers, helpers } = createWorkers();
    const primaryRendered: number[] = [];
    const pool = new ThumbWorkerPool({
      file: () => Promise.resolve(new Blob(['pdf'])),
      known: () => INFO,
      workers,
      layers: () => ({}),
      helperCount: 1,
      renderPrimary: (page) => {
        primaryRendered.push(page);
        return Promise.resolve(bitmap(page));
      },
    });
    const release = pool.retain();
    await flushMicrotasks();
    const promise = pool.render(9, 0.5, new AbortController().signal);
    helpers[0]?.pending[0]?.fail(new WorkerTaskError('file-gone', 'Moved.'));
    const result = await promise;
    expect(result.width).toBe(109);
    expect(helpers[0]?.released).toBe(true);
    expect(primaryRendered).toEqual([9]);
    release();
  });

  it('stripes cold-start renders onto helpers as soon as they open instead of piling them onto primary', async () => {
    const finishers: (() => void)[] = [];
    const { workers, helpers } = createWorkers(() => new Promise<void>((r) => { finishers.push(r); }));
    const primaryPending: { page: number; resolve: () => void }[] = [];
    const pool = new ThumbWorkerPool({
      file: () => Promise.resolve(new Blob(['pdf'])),
      known: () => INFO,
      workers,
      layers: () => ({}),
      helperCount: 2,
      idleMs: 5000,
      renderPrimary: (page) => new Promise<PageBitmap>((resolve) => {
        primaryPending.push({ page, resolve: () => resolve(bitmap(page)) });
      }),
    });
    const release = pool.retain();
    const s1 = new AbortController();
    const s2 = new AbortController();
    const s3 = new AbortController();
    const s4 = new AbortController();

    // Four renders arrive while helpers are still opening: page 1 starts on primary at 0 ms, pages 2–4 wait for helpers.
    const r1 = pool.render(1, 0.5, s1.signal);
    const r2 = pool.render(2, 0.5, s2.signal);
    const r3 = pool.render(3, 0.5, s3.signal);
    const r4 = pool.render(4, 0.5, s4.signal);
    await flushMicrotasks();
    expect(primaryPending.map((p) => p.page)).toEqual([1]);

    // Cancelling a waiting render before helpers open rejects cleanly without dispatching to any worker.
    s4.abort();
    await expect(r4).rejects.toThrow('Cancelled.');

    // Helpers finish opening: pages 2 and 3 immediately dispatch to helper 1 and helper 2 in parallel.
    for (const finish of finishers) finish();
    await flushMicrotasks();
    expect(helpers[0]?.rendered).toEqual([2]);
    expect(helpers[1]?.rendered).toEqual([3]);
    expect(primaryPending.map((p) => p.page)).toEqual([1]);

    primaryPending[0]?.resolve();
    helpers[0]?.pending[0]?.resolve();
    helpers[1]?.pending[0]?.resolve();
    expect((await Promise.all([r1, r2, r3])).map((b) => b.width)).toEqual([101, 102, 103]);
    release();
  });

  it('does not fall back to primary when a helper is disposed by intentional release() or invalidate()', async () => {
    const { workers, helpers } = createWorkers();
    const primaryRendered: number[] = [];
    const pool = new ThumbWorkerPool({
      file: () => Promise.resolve(new Blob(['pdf'])),
      known: () => INFO,
      workers,
      layers: () => ({}),
      helperCount: 1,
      renderPrimary: (page) => {
        primaryRendered.push(page);
        return Promise.resolve(bitmap(page));
      },
    });
    const release = pool.retain();
    await flushMicrotasks();
    const pending = pool.render(5, 0.5, new AbortController().signal);
    pool.release();
    helpers[0]?.pending[0]?.fail(new WorkerTaskError('disposed', 'Disposed.'));
    await expect(pending).rejects.toMatchObject({ kind: 'disposed' });
    expect(primaryRendered).toEqual([]);
    release();
  });

  it('drops a helper on no-document and falls back to primary worker', async () => {
    const { workers, helpers } = createWorkers();
    const primaryRendered: number[] = [];
    const pool = new ThumbWorkerPool({
      file: () => Promise.resolve(new Blob(['pdf'])),
      known: () => INFO,
      workers,
      layers: () => ({}),
      helperCount: 1,
      renderPrimary: (page) => {
        primaryRendered.push(page);
        return Promise.resolve(bitmap(page));
      },
    });
    const release = pool.retain();
    await flushMicrotasks();
    const pending = pool.render(7, 0.5, new AbortController().signal);
    helpers[0]?.pending[0]?.fail(new WorkerTaskError('no-document', 'No PDF is open.'));
    const result = await pending;
    expect(result.width).toBe(107);
    expect(helpers[0]?.released).toBe(true);
    expect(primaryRendered).toEqual([7]);
    release();
  });

  it('reopens fresh helpers when invalidate() happens during cold-start helper opening while still retained', async () => {
    const finishers: (() => void)[] = [];
    const { workers, helpers } = createWorkers(() => new Promise<void>((resolve) => { finishers.push(resolve); }));
    const pool = new ThumbWorkerPool({
      file: () => Promise.resolve(new Blob(['pdf'])),
      known: () => INFO,
      workers,
      layers: () => ({}),
      helperCount: 1,
      renderPrimary: (page) => Promise.resolve(bitmap(page)),
    });
    const release = pool.retain();
    await flushMicrotasks();
    expect(helpers).toHaveLength(1);

    pool.invalidate();
    finishers.shift()?.();
    await flushMicrotasks();
    expect(helpers[0]?.released).toBe(true);
    expect(helpers).toHaveLength(2);

    finishers.shift()?.();
    await flushMicrotasks();
    expect(helpers[1]?.released).toBe(false);
    release();
    expect(helpers[1]?.released).toBe(true);
  });
});
