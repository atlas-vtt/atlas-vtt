import { wasmHelperCount } from '../deviceBudget';
import type { Bend, Windows } from '../network/kernels';
import { simdBytes } from './simdKernels';
import type { WasmPoolOp, WasmPoolReply, WasmPoolRequest } from './wasmPoolProtocol';

/** Helper worker interface so tests can inject fakes without real browser Workers. */
export interface WasmHelperLike {
  postMessage(message: WasmPoolRequest, options?: StructuredSerializeOptions): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<WasmPoolReply>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

interface Pending {
  readonly helper: WasmHelperLike;
  readonly resolve: (buf: ArrayBuffer) => void;
  readonly reject: (err: Error) => void;
  readonly cancel: () => void;
}

interface DispatchedJob {
  readonly promise: Promise<ArrayBuffer>;
  readonly dst: number;
  readonly fallback: () => void;
}

/** Bounded handshake wait so a blocked or OOM nested worker degrades to single-threaded WASM instead of hanging. */
const INIT_TIMEOUT_MS = 5_000;
/** Bounded wait per helper op so a silent/wedged helper is dropped and its strip finished locally. */
const OP_TIMEOUT_MS = 15_000;

function afterTimeout(ms: number, onTimeout: () => void): () => void {
  if (typeof self !== 'undefined' && typeof self.setTimeout === 'function') {
    const id = self.setTimeout(onTimeout, ms);
    return () => self.clearTimeout(id);
  }
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    let active = true;
    const signal = AbortSignal.timeout(ms);
    const listener = (): void => { if (active) onTimeout(); };
    signal.addEventListener('abort', listener, { once: true });
    return () => {
      active = false;
      signal.removeEventListener('abort', listener);
    };
  }
  return () => undefined;
}

/**
 * Pool of helper WebAssembly workers for multi-core CPU inference when WebGL2 is unavailable.
 * Sends raw WASM bytes (~2 KB) for full cross-browser portability, drops dead or silent helpers immediately,
 * and finishes any lost strip locally so an operation never stalls.
 */
export class WasmPool {
  private readonly helpers: WasmHelperLike[] = [];
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private disposed = false;

  private constructor(helpers: WasmHelperLike[], private readonly opTimeoutMs: number) {
    this.helpers = helpers;
  }

  static async create(modelBytes: Uint8Array, makeHelper: () => WasmHelperLike, count?: number, opTimeoutMs = OP_TIMEOUT_MS): Promise<WasmPool | null> {
    const total = count ?? wasmHelperCount();
    if (total <= 0) return null;
    const wasm = simdBytes();
    const helpers: WasmHelperLike[] = [];
    const pool = new WasmPool(helpers, opTimeoutMs);
    try {
      const readyPromises: Promise<void>[] = [];
      for (let i = 0; i < total; i++) {
        const helper = makeHelper();
        helpers.push(helper);
        readyPromises.push(new Promise<void>((resolve, reject) => {
          let settled = false;
          const finish = (fn: () => void): void => {
            if (settled) return;
            settled = true;
            cancel();
            fn();
          };
          const cancel = afterTimeout(INIT_TIMEOUT_MS, () => finish(() => reject(new Error('WASM helper init timed out.'))));
          helper.addEventListener('message', ({ data }) => {
            if ('kind' in data) {
              if (data.kind === 'ready') finish(resolve);
              else finish(() => reject(new Error(data.error)));
              return;
            }
            pool.onReply(helper, data);
          });
          helper.addEventListener('error', () => {
            const err = new Error('WASM helper worker crashed.');
            finish(() => reject(err));
            pool.dropHelper(helper, err);
          });
          const modelCopy = modelBytes.slice().buffer;
          const wasmCopy = wasm.slice().buffer;
          helper.postMessage({ kind: 'init', modelBytes: modelCopy, wasmBytes: wasmCopy }, { transfer: [modelCopy, wasmCopy] });
        }));
      }
      await Promise.all(readyPromises);
      return pool;
    } catch {
      pool.dispose();
      return null;
    }
  }

  /** Total parallel lanes: 1 (caller) + live helpers. */
  get lanes(): number {
    return this.helpers.length + 1;
  }

  project(
    memory: () => Float32Array,
    fromFloat: number,
    outFloat: number,
    pixels: number,
    channels: number,
    outputs: number,
    layer: string,
    bend: Bend,
    runLocal: (firstPixel: number, count: number) => void,
  ): Promise<void> {
    const helpers = [...this.helpers];
    const lanes = helpers.length + 1;
    const step = Math.ceil(pixels / lanes);
    const numbers = memory();
    const jobs: DispatchedJob[] = [];
    for (let lane = 1; lane < lanes; lane++) {
      const first = lane * step;
      const count = Math.min(step, pixels - first);
      if (count <= 0) break;
      const slice = numbers.slice(fromFloat + first * channels, fromFloat + (first + count) * channels).buffer;
      jobs.push({
        dst: outFloat + first * outputs,
        promise: this.send(helpers[lane - 1]!, { kind: 'project', id: 0, layer, bend, pixels: count, channels, data: slice }, [slice]),
        fallback: () => runLocal(first, count),
      });
    }
    runLocal(0, Math.min(step, pixels));
    return this.collect(memory, jobs);
  }

  spatial3x3(
    kind: 'convolve' | 'filter',
    memory: () => Float32Array,
    fromFloat: number,
    outFloat: number,
    width: number,
    height: number,
    channels: number,
    outputs: number,
    step: 1 | 2,
    layer: string,
    bend: Bend,
    runLocal: (y0: number, y1: number) => void,
  ): Promise<void> {
    const helpers = [...this.helpers];
    const lanes = helpers.length + 1;
    const outWidth = width / step;
    const outHeight = height / step;
    const rowsPerLane = Math.ceil(outHeight / lanes);
    const numbers = memory();
    const jobs: DispatchedJob[] = [];
    for (let lane = 1; lane < lanes; lane++) {
      const y0 = lane * rowsPerLane;
      const y1 = Math.min(outHeight, y0 + rowsPerLane);
      if (y0 >= y1) break;
      const inFirst = Math.max(0, y0 * step - 1);
      const inEnd = Math.min(height, (y1 - 1) * step + 2);
      const slice = numbers.slice(fromFloat + inFirst * width * channels, fromFloat + inEnd * width * channels).buffer;
      jobs.push({
        dst: outFloat + y0 * outWidth * outputs,
        promise: this.send(helpers[lane - 1]!, {
          kind, id: 0, layer, step, bend, width, inHeight: inEnd - inFirst, outHeight: y1 - y0, channels,
          firstCenter: y0 * step - inFirst, data: slice,
        }, [slice]),
        fallback: () => runLocal(y0, y1),
      });
    }
    runLocal(0, Math.min(rowsPerLane, outHeight));
    return this.collect(memory, jobs);
  }

  attendInWindows(
    memory: () => Float32Array,
    fromFloat: number,
    outFloat: number,
    windows: Windows,
    runLocal: (winY0: number, winY1: number) => void,
  ): Promise<void> {
    const helpers = [...this.helpers];
    const { heads, size, width, height } = windows;
    const winRows = Math.ceil(height / size);
    const lanes = Math.min(helpers.length + 1, winRows);
    const perLane = Math.ceil(winRows / lanes);
    const filledW = Math.ceil(width / size) * size;
    const inChannels = heads * 96;
    const outChannels = heads * 32;
    const numbers = memory();
    const jobs: DispatchedJob[] = [];
    for (let lane = 1; lane < lanes; lane++) {
      const wy0 = lane * perLane;
      const wy1 = Math.min(winRows, wy0 + perLane);
      if (wy0 >= wy1) break;
      const row0 = wy0 * size;
      const row1 = wy1 * size;
      const validH = Math.min(height, row1) - row0;
      const slice = numbers.slice(fromFloat + row0 * filledW * inChannels, fromFloat + row1 * filledW * inChannels).buffer;
      jobs.push({
        dst: outFloat + row0 * width * outChannels,
        promise: this.send(helpers[lane - 1]!, {
          kind: 'attendInWindows', id: 0, windows: { ...windows, height: validH }, data: slice,
        }, [slice]),
        fallback: () => runLocal(wy0, wy1),
      });
    }
    runLocal(0, Math.min(perLane, winRows));
    return this.collect(memory, jobs);
  }

  dispose(): void {
    this.disposed = true;
    for (const helper of this.helpers.splice(0)) helper.terminate();
    const err = new Error('WASM pool disposed.');
    for (const wait of this.pending.values()) {
      wait.cancel();
      wait.reject(err);
    }
    this.pending.clear();
  }

  private send(helper: WasmHelperLike, op: WasmPoolOp, transfer: Transferable[]): Promise<ArrayBuffer> {
    if (this.disposed) return Promise.reject(new Error('WASM pool disposed.'));
    if (!this.helpers.includes(helper)) return Promise.reject(new Error('WASM helper is gone.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const cancel = afterTimeout(this.opTimeoutMs, () => this.dropHelper(helper, new Error('WASM helper timed out.')));
      this.pending.set(id, { helper, resolve, reject, cancel });
      try {
        helper.postMessage({ ...op, id }, { transfer });
      } catch (error: unknown) {
        this.dropHelper(helper, error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private async collect(memory: () => Float32Array, jobs: readonly DispatchedJob[]): Promise<void> {
    if (jobs.length === 0) return;
    const outcomes = await Promise.allSettled(jobs.map((job) => job.promise));
    if (this.disposed) throw new Error('WASM pool disposed.');
    for (let i = 0; i < outcomes.length; i++) {
      const outcome = outcomes[i]!;
      const job = jobs[i]!;
      if (outcome.status === 'fulfilled') memory().set(new Float32Array(outcome.value), job.dst);
      else job.fallback();
    }
  }

  private onReply(helper: WasmHelperLike, reply: Extract<WasmPoolReply, { readonly id: number }>): void {
    const wait = this.pending.get(reply.id);
    if (!wait) return;
    this.pending.delete(reply.id);
    wait.cancel();
    if ('error' in reply) {
      const err = new Error(reply.error);
      wait.reject(err);
      this.dropHelper(helper, err);
    } else {
      wait.resolve(reply.data);
    }
  }

  /** Removes a dead, crashed, or silent helper so future operations use the remaining lanes or local worker. */
  private dropHelper(helper: WasmHelperLike, error: Error): void {
    const index = this.helpers.indexOf(helper);
    if (index >= 0) {
      this.helpers.splice(index, 1);
      helper.terminate();
    }
    for (const [id, wait] of this.pending) {
      if (wait.helper !== helper) continue;
      this.pending.delete(id);
      wait.cancel();
      wait.reject(error);
    }
  }
}
