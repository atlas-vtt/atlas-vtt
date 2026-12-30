import { nextTask } from '../../../scan/ocr/gunzipBase64';
import type { FigureModel } from '../network/figureModel';
import type { Bend, Kernels, Tensor, Windows } from '../network/kernels';
import { attendAll, attendWindows, raisedByDistance } from './attention';
import { PackedLayers } from './packedLayers';
import { simdKernels } from './simdKernels';
import { WasmMemory } from './wasmMemory';
import type { WasmPool } from './wasmPool';

/** The network's operations on the processor: single-threaded in Node/tests, or sharded across `pool` workers in the app. */

interface Placed extends Tensor {
  /** In bytes. */
  readonly at: number;
}

/** Pixels multiplied before the next weights: their numbers fit the processor's second cache. */
const TOGETHER = 64;
/** How many rows of 3x3 im2col are gathered at once before `multiply`. */
const CONV_BATCH = 4;
/** Minimum pixel count before fanning out across helper workers pays over message-passing overhead. */
const PARALLEL_MIN_PIXELS = 1024;
/** How long the thread is held at a time. */
const TURN_MS = 40;

export async function createWasmKernels(model: FigureModel, pool: WasmPool | null = null): Promise<Kernels> {
  const memory = new WasmMemory();
  const simd = await simdKernels(memory.memory);
  const layers = new PackedLayers(model, memory);
  const raised = new Map<string, number>();
  const normVecs = new Map<string, { readonly stretch: number; readonly shift: number; readonly shiftArr: Float32Array }>();
  const scratch = memory.take(8);
  const placed = new WeakMap<Tensor, Placed>();
  let turn = performance.now();

  const make = (width: number, height: number, channels: number): Placed => {
    const tensor = { width, height, channels, at: memory.take(width * height * channels) };
    placed.set(tensor, tensor);
    return tensor;
  };
  const own = (tensor: Tensor): Placed => {
    const found = placed.get(tensor);
    if (!found) throw new Error('These numbers were freed, or belong to other kernels.');
    return found;
  };
  const bent = (at: number, count: number, bend: Bend): void => {
    if (bend === 'gelu') simd.gelu(at, at + count * 4);
    else if (bend === 'relu') simd.relu(at, at + count * 4);
  };
  const size = (x: Tensor): number => x.width * x.height * x.channels;
  const normLayer = (layer: string): { readonly stretch: number; readonly shift: number; readonly shiftArr: Float32Array } => {
    const known = normVecs.get(layer);
    if (known) return known;
    const stretchArr = layers.vector(`${layer}.weight`);
    const shiftArr = layers.vector(`${layer}.bias`);
    const stretch = memory.take(stretchArr.length);
    const shift = memory.take(shiftArr.length);
    memory.numbers.set(stretchArr, stretch / 4);
    memory.numbers.set(shiftArr, shift / 4);
    const entry = { stretch, shift, shiftArr };
    normVecs.set(layer, entry);
    return entry;
  };

  const projectRange = (from: number, outAt: number, channels: number, at: number, end: number, outputs: number, bend: Bend, firstPixel: number, total: number): void => {
    for (let done = 0; done < total; done += TOGETHER) {
      const count = Math.min(TOGETHER, total - done);
      const p = firstPixel + done;
      const to = outAt + p * outputs * 4;
      simd.multiply(from + p * channels * 4, count, channels * 4, at, end, to, outputs * 4);
      bent(to, count * outputs, bend);
    }
  };

  const spatialRange = (
    kind: 'convolve' | 'filter',
    x: Placed,
    out: Placed,
    step: 1 | 2,
    bend: Bend,
    y0: number,
    y1: number,
    weights: { readonly at: number; readonly end: number; readonly outputs: number } | number,
  ): void => {
    const { channels } = x;
    const rowSize = (x.width + 2) * channels;
    const rows = [memory.take(rowSize), memory.take(rowSize), memory.take(rowSize)] as const;
    const from = x.at / 4;
    const fillRow = (slot: number, y: number): number => {
      const { numbers } = memory;
      const room = rows[slot]!;
      const r4 = room / 4;
      numbers.fill(0, r4, r4 + channels);
      numbers.fill(0, r4 + (x.width + 1) * channels, r4 + rowSize);
      if (y >= 0 && y < x.height) numbers.copyWithin(r4 + channels, from + y * x.width * channels, from + (y + 1) * x.width * channels);
      else numbers.fill(0, r4 + channels, r4 + (x.width + 1) * channels);
      return room;
    };
    if (kind === 'filter') {
      const wAt = weights as number;
      for (let oy = y0; oy < y1; oy++) {
        const sy = oy * step;
        const to = out.at + oy * out.width * channels * 4;
        simd.filterRow(fillRow(0, sy - 1), fillRow(1, sy), fillRow(2, sy + 1), out.width, step * channels * 4, channels * 4, wAt, to);
        bent(to, out.width * channels, bend);
      }
    } else {
      const { at, end, outputs } = weights as { readonly at: number; readonly end: number; readonly outputs: number };
      const batchRows = Math.min(CONV_BATCH, y1 - y0);
      const gathered = memory.take(batchRows * out.width * 9 * channels);
      for (let yStart = y0; yStart < y1; yStart += batchRows) {
        const countRows = Math.min(batchRows, y1 - yStart);
        for (let b = 0; b < countRows; b++) {
          const sy = (yStart + b) * step;
          simd.gatherRow(fillRow(0, sy - 1), fillRow(1, sy), fillRow(2, sy + 1), out.width, step * channels * 4, channels * 4, gathered + b * out.width * 9 * channels * 4);
        }
        const to = out.at + yStart * out.width * outputs * 4;
        simd.multiply(gathered, countRows * out.width, 9 * channels * 4, at, end, to, outputs * 4);
        bent(to, countRows * out.width * outputs, bend);
      }
      memory.give(gathered, batchRows * out.width * 9 * channels);
    }
    for (const room of rows) memory.give(room, rowSize);
  };

  const raiseOf = (windows: Windows): number => {
    let raise = raised.get(windows.bias);
    if (raise === undefined) raised.set(windows.bias, raise = raisedByDistance(memory, layers.vector(windows.bias), windows));
    return raise;
  };

  const kernels: Kernels = {
    kind: 'wasm',
    input(numbers, width, height, channels): Tensor {
      const x = make(width, height, channels);
      memory.numbers.set(numbers, x.at / 4);
      return x;
    },
    project(x, layer, bend = 'none'): Tensor {
      const { at, end, outputs } = layers.matrix(layer);
      const out = make(x.width, x.height, outputs);
      projectRange(own(x).at, out.at, x.channels, at, end, outputs, bend, 0, x.width * x.height);
      return out;
    },
    async projectAsync(x, layer, bend = 'none'): Promise<Tensor> {
      const pixels = x.width * x.height;
      if (!pool || pixels < PARALLEL_MIN_PIXELS) return kernels.project(x, layer, bend);
      const { at, end, outputs } = layers.matrix(layer);
      const out = make(x.width, x.height, outputs);
      const from = own(x).at;
      await pool.project(() => memory.numbers, from / 4, out.at / 4, pixels, x.channels, outputs, layer, bend, (first, count) => {
        projectRange(from, out.at, x.channels, at, end, outputs, bend, first, count);
      });
      return out;
    },
    convolve(x, layer, step, bend = 'none'): Tensor {
      const weights = layers.matrix(layer);
      const out = make(x.width / step, x.height / step, weights.outputs);
      spatialRange('convolve', own(x), out, step, bend, 0, out.height, weights);
      return out;
    },
    async convolveAsync(x, layer, step, bend = 'none'): Promise<Tensor> {
      if (!pool || (x.width / step) * (x.height / step) < PARALLEL_MIN_PIXELS) return kernels.convolve(x, layer, step, bend);
      const weights = layers.matrix(layer);
      const src = own(x);
      const out = make(x.width / step, x.height / step, weights.outputs);
      await pool.spatial3x3('convolve', () => memory.numbers, src.at / 4, out.at / 4, x.width, x.height, x.channels, weights.outputs, step, layer, bend, (y0, y1) => {
        spatialRange('convolve', src, out, step, bend, y0, y1, weights);
      });
      return out;
    },
    filter(x, layer, step, bend = 'none'): Tensor {
      const weights = layers.filter(layer);
      const out = make(x.width / step, x.height / step, x.channels);
      spatialRange('filter', own(x), out, step, bend, 0, out.height, weights);
      return out;
    },
    async filterAsync(x, layer, step, bend = 'none'): Promise<Tensor> {
      if (!pool || (x.width / step) * (x.height / step) < PARALLEL_MIN_PIXELS) return kernels.filter(x, layer, step, bend);
      const weights = layers.filter(layer);
      const src = own(x);
      const out = make(x.width / step, x.height / step, x.channels);
      await pool.spatial3x3('filter', () => memory.numbers, src.at / 4, out.at / 4, x.width, x.height, x.channels, x.channels, step, layer, bend, (y0, y1) => {
        spatialRange('filter', src, out, step, bend, y0, y1, weights);
      });
      return out;
    },
    normalise(x, layer, bend = 'none', filled = x): Tensor {
      const { channels } = x;
      const { stretch, shift, shiftArr } = normLayer(layer);
      const out = make(filled.width, filled.height, channels);
      const { numbers } = memory;
      numbers[scratch / 4 + 4] = 1 / channels;
      const from = own(x).at;
      const pixelBytes = channels * 4;
      if (filled.width === x.width && filled.height === x.height) {
        simd.normalise(from, x.width * x.height, pixelBytes, stretch, shift, out.at, scratch);
      } else {
        for (let y = 0; y < x.height; y++) {
          const dstRow = out.at + y * filled.width * pixelBytes;
          simd.normalise(from + y * x.width * pixelBytes, x.width, pixelBytes, stretch, shift, dstRow, scratch);
          for (let col = x.width; col < filled.width; col++) numbers.set(shiftArr, dstRow / 4 + col * channels);
        }
        for (let y = x.height; y < filled.height; y++) {
          const dstRow = out.at / 4 + y * filled.width * channels;
          for (let col = 0; col < filled.width; col++) numbers.set(shiftArr, dstRow + col * channels);
        }
      }
      bent(out.at, size(out), bend);
      return out;
    },
    sum(a, b, bend = 'none'): Tensor {
      if (size(a) !== size(b)) throw new Error('Only numbers of one size are added.');
      const out = make(a.width, a.height, a.channels);
      simd.sum(own(a).at, own(b).at, out.at, out.at + size(out) * 4);
      bent(out.at, size(out), bend);
      return out;
    },
    attendInWindows(x, windows: Windows): Tensor {
      const out = make(windows.width, windows.height, x.channels / 3);
      attendWindows(simd, memory, own(x).at / 4, out.at / 4, windows, raiseOf(windows));
      return out;
    },
    async attendInWindowsAsync(x, windows: Windows): Promise<Tensor> {
      if (!pool || windows.width * windows.height < PARALLEL_MIN_PIXELS) return kernels.attendInWindows(x, windows);
      const out = make(windows.width, windows.height, x.channels / 3);
      const raise = raiseOf(windows);
      const from = own(x).at / 4;
      await pool.attendInWindows(() => memory.numbers, from, out.at / 4, windows, (_wy0, wy1) => {
        attendWindows(simd, memory, from, out.at / 4, { ...windows, height: Math.min(windows.height, wy1 * windows.size) }, raise);
      });
      return out;
    },
    attend(queries, keys, values, heads): Tensor {
      const count = queries.width * queries.height;
      const out = make(queries.width, queries.height, values.channels);
      const part = (x: Placed): { at: number; stride: number } => ({ at: x.at / 4, stride: x.channels });
      attendAll(simd, memory, { queries: part(own(queries)), keys: part(own(keys)), values: part(own(values)), out: part(out) }, count, keys.width * keys.height, heads);
      return out;
    },
    unfold(x, bend = 'none'): Tensor {
      const channels = x.channels / 4;
      const out = make(x.width * 2, x.height * 2, channels);
      const { numbers } = memory;
      const from = own(x).at / 4;
      const outBase = out.at / 4;
      for (let y = 0; y < out.height; y++) {
        const srcRow = (y >> 1) * x.width * x.channels + (y & 1) * 2 * channels;
        const dstRow = outBase + y * out.width * channels;
        for (let col = 0; col < out.width; col++) {
          const at = from + srcRow + (col >> 1) * x.channels + (col & 1) * channels;
          numbers.copyWithin(dstRow + col * channels, at, at + channels);
        }
      }
      bent(out.at, size(out), bend);
      return out;
    },
    match(x, looks): Tensor {
      const { channels } = x;
      const out = make(x.width, x.height, 4);
      const packed = memory.take(channels * 4);
      const { numbers } = memory;
      const p4 = packed / 4;
      numbers.fill(0, p4, p4 + channels * 4);
      for (let k = 0; k < looks.length && k < 4; k++) {
        const { vectors, row } = looks[k]!;
        const vAt = own(vectors).at / 4 + row * channels;
        for (let c = 0; c < channels; c++) numbers[p4 + c * 4 + k] = numbers[vAt + c]!;
      }
      simd.match4(own(x).at, x.width * x.height, channels * 4, packed, out.at);
      memory.give(packed, channels * 4);
      return out;
    },
    read: (x) => Promise.resolve(memory.numbers.slice(own(x).at / 4, own(x).at / 4 + size(x))),
    free(...tensors): void {
      for (const tensor of tensors) {
        const { at } = own(tensor);
        placed.delete(tensor);
        memory.give(at, size(tensor));
      }
    },
    async pause(): Promise<void> {
      if (performance.now() - turn < TURN_MS) return;
      await nextTask();
      turn = performance.now();
    },
    rest: (): void => undefined,
    dispose(): void {
      raised.clear();
      normVecs.clear();
    },
  };
  return kernels;
}
