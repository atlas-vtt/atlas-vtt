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
/** How long the thread is held at a time. */
const TURN_MS = 40;
const STEADY = 1e-6;

export async function createWasmKernels(model: FigureModel): Promise<Kernels> {
  const memory = new WasmMemory();
  const simd = await simdKernels(memory.memory);
  const layers = new PackedLayers(model, memory);
  const raised = new Map<string, number>();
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
      const gathered = memory.take(out.width * 9 * channels);
      const { numbers } = memory;
      const from = own(x).at / 4;
      for (let y = 0; y < out.height; y++) {
        numbers.fill(0, gathered / 4, gathered / 4 + out.width * 9 * channels);
        for (let line = 0; line < 3; line++) {
          const row = y * step + line - 1;
          if (row < 0 || row >= x.height) continue;
          for (let column = 0; column < out.width; column++) {
            const left = column * step - 1;
            const first = Math.max(0, left);
            const last = Math.min(x.width, left + 3);
            const source = from + (row * x.width + first) * channels;
            numbers.copyWithin(gathered / 4 + ((column * 3 + line) * 3 + first - left) * channels, source, source + (last - first) * channels);
          }
        }
        const to = out.at + y * out.width * outputs * 4;
        simd.multiply(gathered, out.width, 9 * channels * 4, at, end, to, outputs * 4);
        bent(to, out.width * outputs, bend);
      }
      memory.give(gathered, out.width * 9 * channels);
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
      /** Row `y` with an empty pixel at both ends, kept until three rows on. */
      const edged = (y: number): number => {
        const room = rows[(y + 3) % 3] ?? rows[0];
        numbers.fill(0, room / 4, room / 4 + rowSize);
        if (y >= 0 && y < x.height) numbers.copyWithin(room / 4 + channels, from + y * x.width * channels, from + (y + 1) * x.width * channels);
        return room;
      };
      edged(-1);
      edged(0);
      for (let y = 0; y < x.height; y++) {
        edged(y + 1);
        if (y % step !== 0) continue;
        const [above, middle, below] = [y - 1, y, y + 1].map((line) => rows[(line + 3) % 3] ?? rows[0]);
        const to = out.at + (y / step) * out.width * channels * 4;
        simd.filterRow(above ?? 0, middle ?? 0, below ?? 0, out.width, step * channels * 4, channels * 4, weights, to);
        bent(to, out.width * channels, bend);
      }
      for (const room of rows) memory.give(room, rowSize);
      return out;
    },
    normalise(x, layer, bend = 'none', filled = x): Tensor {
      const { channels } = x;
      const stretch = layers.vector(`${layer}.weight`);
      const shift = layers.vector(`${layer}.bias`);
      const out = make(filled.width, filled.height, channels);
      const { numbers } = memory;
      const from = own(x).at / 4;
      for (let y = 0; y < filled.height; y++) for (let column = 0; column < filled.width; column++) {
        const to = out.at / 4 + (y * filled.width + column) * channels;
        if (y >= x.height || column >= x.width) {
          numbers.set(shift, to);
          continue;
        }
        const at = from + (y * x.width + column) * channels;
        let mean = 0;
        for (let i = 0; i < channels; i++) mean += numbers[at + i] ?? 0;
        mean /= channels;
        let variance = 0;
        for (let i = 0; i < channels; i++) variance += ((numbers[at + i] ?? 0) - mean) ** 2;
        const factor = 1 / Math.sqrt(variance / channels + STEADY);
        for (let i = 0; i < channels; i++) numbers[to + i] = ((numbers[at + i] ?? 0) - mean) * factor * (stretch[i] ?? 0) + (shift[i] ?? 0);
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
      for (let y = 0; y < out.height; y++) for (let column = 0; column < out.width; column++) {
        const at = from + ((y >> 1) * x.width + (column >> 1)) * x.channels + ((y & 1) * 2 + (column & 1)) * channels;
        const to = out.at / 4 + (y * out.width + column) * channels;
        for (let i = 0; i < channels; i++) numbers[to + i] = numbers[at + i] ?? 0;
      }
      bent(out.at, size(out), bend);
      return out;
    },
    match(x, looks): Tensor {
      const out = make(x.width, x.height, 4);
      const { numbers } = memory;
      const from = own(x).at / 4;
      numbers.fill(0, out.at / 4, out.at / 4 + size(out));
      looks.forEach(({ vectors, row }, index) => {
        const vector = numbers.slice(own(vectors).at / 4 + row * x.channels, own(vectors).at / 4 + (row + 1) * x.channels);
        for (let pixel = 0; pixel < x.width * x.height; pixel++) {
          let total = 0;
          for (let i = 0; i < x.channels; i++) total += (numbers[from + pixel * x.channels + i] ?? 0) * (vector[i] ?? 0);
          numbers[out.at / 4 + pixel * 4 + index] = total;
        }
      });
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
    },
  };
}
