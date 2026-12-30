import type { Bend, Windows } from '../network/kernels';
import { simdModule } from './simdKernels';
import type { WasmPoolOp, WasmPoolReply, WasmPoolRequest } from './wasmPoolProtocol';

/** Helper worker interface so tests can inject fakes without real browser Workers. */
export interface WasmHelperLike {
  postMessage(message: WasmPoolRequest, options?: StructuredSerializeOptions): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<WasmPoolReply>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

interface Pending {
  readonly resolve: (buf: ArrayBuffer) => void;
  readonly reject: (err: Error) => void;
}

/** At most 3 helpers beside the main cut worker (4 cores total, bounded RAM). */
const MAX_HELPERS = 3;

/**
 * Pool of helper WebAssembly workers for multi-core CPU inference when WebGL2 is unavailable.
 * Shares one compiled SIMD module across helpers and dispatches row strips in parallel with the caller's own strip.
 */
export class WasmPool {
  private readonly helpers: WasmHelperLike[] = [];
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private disposed = false;

  private constructor(helpers: WasmHelperLike[]) {
    this.helpers = helpers;
  }

  static async create(modelBytes: Uint8Array, makeHelper: () => WasmHelperLike, count?: number): Promise<WasmPool | null> {
    const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
    const total = count ?? Math.min(MAX_HELPERS, Math.max(1, cores - 1));
    if (total <= 0) return null;
    const wasm = await simdModule();
    const helpers: WasmHelperLike[] = [];
    const pool = new WasmPool(helpers);
    try {
      for (let i = 0; i < total; i++) {
        const helper = makeHelper();
        helper.addEventListener('message', ({ data }) => pool.onReply(data));
        helper.addEventListener('error', () => pool.failAll(new Error('WASM helper worker crashed.')));
        const copy = modelBytes.slice().buffer;
        helper.postMessage({ kind: 'init', modelBytes: copy, wasm }, { transfer: [copy] });
        helpers.push(helper);
      }
      return pool;
    } catch {
      pool.dispose();
      return null;
    }
  }

  /** Total parallel lanes: 1 (caller) + helpers. */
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
    const numbers = memory();
    const lanes = this.lanes;
    const step = Math.ceil(pixels / lanes);
    const jobs: { readonly promise: Promise<ArrayBuffer>; readonly dst: number }[] = [];
    for (let lane = 1; lane < lanes; lane++) {
      const first = lane * step;
      const count = Math.min(step, pixels - first);
      if (count <= 0) break;
      const slice = numbers.slice(fromFloat + first * channels, fromFloat + (first + count) * channels).buffer;
      jobs.push({
        dst: outFloat + first * outputs,
        promise: this.send(lane - 1, { kind: 'project', id: 0, layer, bend, pixels: count, channels, data: slice }, [slice]),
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
    const numbers = memory();
    const outWidth = width / step;
    const outHeight = height / step;
    const lanes = this.lanes;
    const rowsPerLane = Math.ceil(outHeight / lanes);
    const jobs: { readonly promise: Promise<ArrayBuffer>; readonly dst: number }[] = [];
    for (let lane = 1; lane < lanes; lane++) {
      const y0 = lane * rowsPerLane;
      const y1 = Math.min(outHeight, y0 + rowsPerLane);
      if (y0 >= y1) break;
      const inFirst = Math.max(0, y0 * step - 1);
      const inEnd = Math.min(height, (y1 - 1) * step + 2);
      const slice = numbers.slice(fromFloat + inFirst * width * channels, fromFloat + inEnd * width * channels).buffer;
      jobs.push({
        dst: outFloat + y0 * outWidth * outputs,
        promise: this.send(lane - 1, {
          kind, id: 0, layer, step, bend, width, inHeight: inEnd - inFirst, outHeight: y1 - y0, channels,
          firstCenter: y0 * step - inFirst, data: slice,
        }, [slice]),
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
    const numbers = memory();
    const { heads, size, width, height } = windows;
    const winRows = Math.ceil(height / size);
    const lanes = Math.min(this.lanes, winRows);
    const perLane = Math.ceil(winRows / lanes);
    const filledW = Math.ceil(width / size) * size;
    const inChannels = heads * 96;
    const outChannels = heads * 32;
    const jobs: { readonly promise: Promise<ArrayBuffer>; readonly dst: number }[] = [];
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
        promise: this.send(lane - 1, {
          kind: 'attendInWindows', id: 0, windows: { ...windows, height: validH }, data: slice,
        }, [slice]),
      });
    }
    runLocal(0, Math.min(perLane, winRows));
    return this.collect(memory, jobs);
  }

  dispose(): void {
    this.disposed = true;
    for (const helper of this.helpers) helper.terminate();
    this.helpers.length = 0;
    this.failAll(new Error('WASM pool disposed.'));
  }

  private send(helperIndex: number, op: WasmPoolOp, transfer: Transferable[]): Promise<ArrayBuffer> {
    if (this.disposed) return Promise.reject(new Error('WASM pool disposed.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.helpers[helperIndex]!.postMessage({ ...op, id }, { transfer });
    });
  }

  private async collect(memory: () => Float32Array, jobs: readonly { readonly promise: Promise<ArrayBuffer>; readonly dst: number }[]): Promise<void> {
    const results = await Promise.all(jobs.map((job) => job.promise));
    const numbers = memory();
    for (let i = 0; i < results.length; i++) numbers.set(new Float32Array(results[i]!), jobs[i]!.dst);
  }

  private onReply(reply: WasmPoolReply): void {
    const wait = this.pending.get(reply.id);
    if (!wait) return;
    this.pending.delete(reply.id);
    if ('error' in reply) wait.reject(new Error(reply.error));
    else wait.resolve(reply.data);
  }

  private failAll(error: Error): void {
    for (const wait of this.pending.values()) wait.reject(error);
    this.pending.clear();
  }
}
