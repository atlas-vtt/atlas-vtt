import { nextTask } from '../../../scan/ocr/gunzipBase64';
import type { FigureModel } from '../network/figureModel';
import type { Bend, Kernels, Tensor, Windows } from '../network/kernels';
import { attendAll, attendWindows, raisedByDistance } from './attention';
import { PackedLayers } from './packedLayers';
import { simdKernels } from './simdKernels';
import { WasmMemory } from './wasmMemory';

/** The network's operations on the processor, in this thread: for machines without a graphics card the plugin may use. */

interface Placed extends Tensor {
  /** In bytes. */
  readonly at: number;
}

/** Pixels multiplied before the next weights: their numbers fit the processor's second cache. */
const TOGETHER = 64;
/** How many rows of 3x3 im2col are gathered at once before `multiply`. */
const CONV_BATCH = 4;
/** How long the thread is held at a time. */
const TURN_MS = 40;

export async function createWasmKernels(model: FigureModel): Promise<Kernels> {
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

  return {
    kind: 'wasm',
    input(numbers, width, height, channels): Tensor {
      const x = make(width, height, channels);
      memory.numbers.set(numbers, x.at / 4);
      return x;
    },
    project(x, layer, bend = 'none'): Tensor {
      const { at, end, outputs } = layers.matrix(layer);
      const out = make(x.width, x.height, outputs);
      const from = own(x).at;
      const pixels = x.width * x.height;
      for (let first = 0; first < pixels; first += TOGETHER) {
        const count = Math.min(TOGETHER, pixels - first);
        const to = out.at + first * outputs * 4;
        simd.multiply(from + first * x.channels * 4, count, x.channels * 4, at, end, to, outputs * 4);
        bent(to, count * outputs, bend);
      }
      return out;
    },
    convolve(x, layer, step, bend = 'none'): Tensor {
      const { at, end, outputs } = layers.matrix(layer);
      const out = make(x.width / step, x.height / step, outputs);
      const { channels } = x;
      const rowSize = (x.width + 2) * channels;
      const rows = [memory.take(rowSize), memory.take(rowSize), memory.take(rowSize)] as const;
      const batchRows = Math.min(CONV_BATCH, out.height);
      const gathered = memory.take(batchRows * out.width * 9 * channels);
      const { numbers } = memory;
      const from = own(x).at / 4;
      const edged = (y: number): number => {
        const room = rows[((y % 3) + 3) % 3]!;
        const r4 = room / 4;
        numbers.fill(0, r4, r4 + channels);
        numbers.fill(0, r4 + (x.width + 1) * channels, r4 + rowSize);
        if (y >= 0 && y < x.height) numbers.copyWithin(r4 + channels, from + y * x.width * channels, from + (y + 1) * x.width * channels);
        else numbers.fill(0, r4 + channels, r4 + (x.width + 1) * channels);
        return room;
      };
      edged(-1);
      edged(0);
      let yNext = 1;
      for (let yStart = 0; yStart < out.height; yStart += batchRows) {
        const countRows = Math.min(batchRows, out.height - yStart);
        for (let b = 0; b < countRows; b++) {
          const sy = (yStart + b) * step;
          while (yNext <= sy + 1) edged(yNext++);
          const above = rows[(((sy - 1) % 3) + 3) % 3]!;
          const middle = rows[((sy % 3) + 3) % 3]!;
          const below = rows[(((sy + 1) % 3) + 3) % 3]!;
          simd.gatherRow(above, middle, below, out.width, step * channels * 4, channels * 4, gathered + b * out.width * 9 * channels * 4);
        }
        const to = out.at + yStart * out.width * outputs * 4;
        simd.multiply(gathered, countRows * out.width, 9 * channels * 4, at, end, to, outputs * 4);
        bent(to, countRows * out.width * outputs, bend);
      }
      memory.give(gathered, batchRows * out.width * 9 * channels);
      for (const room of rows) memory.give(room, rowSize);
      return out;
    },
    filter(x, layer, step, bend = 'none'): Tensor {
      const weights = layers.filter(layer);
      const { channels } = x;
      const out = make(x.width / step, x.height / step, channels);
      const rowSize = (x.width + 2) * channels;
      const rows = [memory.take(rowSize), memory.take(rowSize), memory.take(rowSize)] as const;
      const { numbers } = memory;
      const from = own(x).at / 4;
      const edged = (y: number): number => {
        const room = rows[(y + 3) % 3]!;
        const r4 = room / 4;
        numbers.fill(0, r4, r4 + channels);
        numbers.fill(0, r4 + (x.width + 1) * channels, r4 + rowSize);
        if (y >= 0 && y < x.height) numbers.copyWithin(r4 + channels, from + y * x.width * channels, from + (y + 1) * x.width * channels);
        else numbers.fill(0, r4 + channels, r4 + (x.width + 1) * channels);
        return room;
      };
      edged(-1);
      edged(0);
      for (let y = 0; y < x.height; y++) {
        edged(y + 1);
        if (y % step !== 0) continue;
        const above = rows[(y + 2) % 3]!;
        const middle = rows[(y + 3) % 3]!;
        const below = rows[(y + 4) % 3]!;
        const to = out.at + (y / step) * out.width * channels * 4;
        simd.filterRow(above, middle, below, out.width, step * channels * 4, channels * 4, weights, to);
        bent(to, out.width * channels, bend);
      }
      for (const room of rows) memory.give(room, rowSize);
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
      let raise = raised.get(windows.bias);
      if (raise === undefined) raised.set(windows.bias, raise = raisedByDistance(memory, layers.vector(windows.bias), windows));
      attendWindows(simd, memory, own(x).at / 4, out.at / 4, windows, raise);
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
      const outW = out.width;
      const inC = x.channels;
      const inW = x.width;
      for (let y = 0; y < out.height; y++) {
        const srcRow = (y >> 1) * inW * inC + (y & 1) * 2 * channels;
        const dstRow = outBase + y * outW * channels;
        for (let col = 0; col < outW; col++) {
          const at = from + srcRow + (col >> 1) * inC + (col & 1) * channels;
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
    // A WebAssembly memory never shrinks: it goes when the kernels do.
    rest: (): void => undefined,
    dispose(): void {
      raised.clear();
      normVecs.clear();
    },
  };
}
