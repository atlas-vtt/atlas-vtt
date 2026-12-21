import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkerPool, type RawWorker } from '../../src/worker/workerPool';
import type { RequestMessage, ResponseMessage } from '../../src/worker/protocol';

// Minimal valid WebAssembly module (magic + version) so WebAssembly.compile produces a real Module.
const TINY_WASM = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

class FakeRawWorker implements RawWorker {
  readonly messages: unknown[] = [];
  terminated = false;
  private readonly onMessage: ((event: MessageEvent<ResponseMessage>) => void)[] = [];
  private readonly onError: ((event: ErrorEvent) => void)[] = [];

  postMessage(message: unknown): void {
    this.messages.push(message);
  }

  addEventListener(type: 'message' | 'error', listener: ((event: MessageEvent<ResponseMessage>) => void) & ((event: ErrorEvent) => void)): void {
    if (type === 'message') this.onMessage.push(listener);
    else this.onError.push(listener);
  }

  terminate(): void {
    this.terminated = true;
  }

  requests(): RequestMessage[] {
    return this.messages.filter((msg): msg is RequestMessage => typeof msg === 'object' && msg !== null && 'request' in msg);
  }

  answer(id: number, result: Extract<ResponseMessage, { ok: true }>['result']): void {
    for (const listener of this.onMessage) listener(new MessageEvent('message', { data: { id, ok: true, result } }));
  }

  crash(): void {
    for (const listener of this.onError) listener(new Event('error') as ErrorEvent);
  }
}

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

describe('WorkerPool', () => {
  beforeEach(() => {
    vi.stubGlobal('window', globalThis);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('compiles wasm once and sends the same module to every started worker', async () => {
    const spawned: FakeRawWorker[] = [];
    let compiles = 0;
    let compiling: Promise<WebAssembly.Module> = Promise.resolve(new WebAssembly.Module(TINY_WASM));
    const pool = new WorkerPool({
      makeWorker: () => {
        const w = new FakeRawWorker();
        spawned.push(w);
        return w;
      },
      compileWasm: () => {
        compiles++;
        compiling = WebAssembly.compile(TINY_WASM);
        return compiling;
      },
    });
    const first = pool.create();
    const second = pool.create();
    first.start();
    second.start();
    await compiling;
    await flush();
    expect(compiles).toBe(1);
    expect(spawned).toHaveLength(2);
    const m0 = spawned[0]?.messages[0] as { initWasm?: WebAssembly.Module } | undefined;
    const m1 = spawned[1]?.messages[0] as { initWasm?: WebAssembly.Module } | undefined;
    expect(m0?.initWasm).toBeInstanceOf(WebAssembly.Module);
    expect(m1?.initWasm).toBe(m0?.initWasm);
    pool.disposeAll();
  });

  it('closes and reuses one idle worker under the wasm memory cap, and disposes oversized or extra workers', async () => {
    const spawned: FakeRawWorker[] = [];
    const pool = new WorkerPool({
      makeWorker: () => {
        const w = new FakeRawWorker();
        spawned.push(w);
        return w;
      },
      compileWasm: () => WebAssembly.compile(TINY_WASM),
      maxSpareWasmBytes: 1000,
    });

    const c1 = pool.create();
    c1.start();
    await flush();
    pool.release(c1);
    const close1 = spawned[0]?.requests().at(-1);
    expect(close1?.request).toEqual({ method: 'close' });
    spawned[0]?.answer(close1?.id ?? 0, { wasmBytes: 500 });
    await flush();
    expect(spawned[0]?.terminated).toBe(false);

    // Next create reuses c1 without spawning a second worker.
    const reused = pool.create();
    expect(reused).toBe(c1);
    expect(spawned).toHaveLength(1);

    // Releasing an oversized worker terminates it instead of pooling.
    pool.release(reused);
    const close2 = spawned[0]?.requests().at(-1);
    spawned[0]?.answer(close2?.id ?? 0, { wasmBytes: 2000 });
    await flush();
    expect(spawned[0]?.terminated).toBe(true);

    // Releasing a client while a task is still running disposes it immediately.
    const c2 = pool.create();
    const pending = c2.call({ method: 'scan-layer', page: 0 }).catch(() => 'disposed');
    pool.release(c2);
    expect(await pending).toBe('disposed');
    expect(spawned[1]?.terminated).toBe(true);

    // At most one spare worker is kept.
    const c3 = pool.create();
    const c4 = pool.create();
    c3.start();
    c4.start();
    await flush();
    pool.release(c3);
    const close3 = spawned[2]?.requests().at(-1);
    spawned[2]?.answer(close3?.id ?? 0, { wasmBytes: 100 });
    await flush();
    pool.release(c4);
    expect(spawned[2]?.terminated).toBe(false);
    expect(spawned[3]?.terminated).toBe(true);

    pool.disposeAll();
    expect(spawned[2]?.terminated).toBe(true);
  });

  it('disposes active, closing, and idle-crashed workers cleanly', async () => {
    const spawned: FakeRawWorker[] = [];
    const pool = new WorkerPool({
      makeWorker: () => {
        const w = new FakeRawWorker();
        spawned.push(w);
        return w;
      },
      compileWasm: () => WebAssembly.compile(TINY_WASM),
    });

    // Worker crashing while idle in the spare slot is not handed out broken.
    const c1 = pool.create();
    c1.start();
    await flush();
    pool.release(c1);
    const close1 = spawned[0]?.requests().at(-1);
    spawned[0]?.answer(close1?.id ?? 0, { wasmBytes: 100 });
    await flush();
    spawned[0]?.crash();
    expect(spawned[0]?.terminated).toBe(true);
    const fresh = pool.create();
    expect(fresh).not.toBe(c1);

    // disposeAll terminates a worker currently awaiting close.
    fresh.start();
    await flush();
    pool.release(fresh);
    expect(spawned[1]?.terminated).toBe(false);
    pool.disposeAll();
    expect(spawned[1]?.terminated).toBe(true);
  });

  it('pre-warms one spare worker idempotently and hands it to the next create', async () => {
    const spawned: FakeRawWorker[] = [];
    const pool = new WorkerPool({
      makeWorker: () => {
        const w = new FakeRawWorker();
        spawned.push(w);
        return w;
      },
      compileWasm: () => WebAssembly.compile(TINY_WASM),
    });

    pool.warm();
    pool.warm();
    await flush();
    expect(spawned).toHaveLength(1);
    const client = pool.create();
    expect(spawned).toHaveLength(1);
    client.start();
    expect(spawned).toHaveLength(1);

    pool.disposeAll();
    expect(spawned[0]?.terminated).toBe(true);
    pool.warm();
    expect(spawned).toHaveLength(1);
  });
});
