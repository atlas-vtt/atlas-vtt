import type { Windows } from '../network/kernels';
import { PANEL, type SimdKernels } from './simdKernels';
import type { WasmMemory } from './wasmMemory';

/**
 * Attention with the processor: how well each query fits each key, as shares of one, and the values mixed by them. Keys
 * and values are laid out as the weights of a layer, so both steps are `multiply`.
 */

/** Where one head's part of a row of vectors lies, in numbers: vector `i` starts at `at + i * stride`. */
interface Part {
  readonly at: number;
  readonly stride: number;
}

const UNWANTED = -1e30;
const roundUp = (count: number): number => Math.ceil(count / PANEL) * PANEL;

/** Room for the queries of one head, its keys and values as layers, the scores and the result. */
class HeadRoom {
  readonly columns: number;
  readonly queries: number;
  readonly keys: number;
  readonly values: number;
  readonly scores: number;
  readonly result: number;
  readonly scratch: number;
  private readonly sizes: readonly number[];

  constructor(private readonly memory: WasmMemory, readonly asking: number, readonly asked: number, readonly depth: number) {
    this.columns = roundUp(asked);
    this.sizes = [asking * depth, this.columns * (depth + 1), depth * (this.columns + 1), asking * this.columns, asking * depth, 4];
    const [queries = 0, keys = 0, values = 0, scores = 0, result = 0, scratch = 0] = this.sizes.map((size) => memory.take(size));
    this.queries = queries;
    this.keys = keys;
    this.values = values;
    this.scores = scores;
    this.result = result;
    this.scratch = scratch;
    // Biases, and the places past the last key, stay zero.
    memory.numbers.fill(0, keys / 4, keys / 4 + this.columns * (depth + 1));
    memory.numbers.fill(0, values / 4, values / 4 + depth * (this.columns + 1));
  }

  give(): void {
    [this.queries, this.keys, this.values, this.scores, this.result, this.scratch].forEach((at, index) => this.memory.give(at, this.sizes[index] ?? 0));
  }

  setQuery(index: number, from: number): void {
    const { numbers } = this.memory;
    numbers.copyWithin(this.queries / 4 + index * this.depth, from, from + this.depth);
  }

  setKey(index: number, from: number, scale: number): void {
    const { numbers } = this.memory;
    const depth = this.depth;
    const to = (this.keys >> 2) + ((index / PANEL) | 0) * PANEL * (depth + 1) + (index % PANEL) + PANEL;
    for (let i = 0; i < depth; i++) numbers[to + i * PANEL] = numbers[from + i]! * scale;
  }

  setValue(index: number, from: number): void {
    const { numbers } = this.memory;
    const depth = this.depth;
    const panel = PANEL * (this.columns + 1);
    const base = (this.values >> 2) + (index + 1) * PANEL;
    for (let i = 0, pOff = base; i < depth; i += PANEL, pOff += panel) {
      numbers.copyWithin(pOff, from + i, from + i + PANEL);
    }
  }

  /** `raise` is added to the scores before they become shares: a row for each query, `raiseStep` bytes apart. */
  mix(simd: SimdKernels, raise: number, raiseStep: number): void {
    const rowBytes = this.columns * 4;
    simd.multiply(this.queries, this.asking, this.depth * 4, this.keys, this.keys + this.columns * (this.depth + 1) * 4, this.scores, rowBytes);
    simd.softmax(this.scores, this.scores + this.asking * rowBytes, rowBytes, raise, raiseStep, this.scratch);
    simd.multiply(this.scores, this.asking, rowBytes, this.values, this.values + this.depth * (this.columns + 1) * 4, this.result, this.depth * 4);
  }
}

/** `count` queries over `asked` keys, `heads` side by side in the channels. Addresses in numbers but for the kernels'. */
export function attendAll(simd: SimdKernels, memory: WasmMemory, parts: { readonly queries: Part; readonly keys: Part; readonly values: Part; readonly out: Part }, count: number, asked: number, heads: number): void {
  const depth = parts.queries.stride / heads;
  const room = new HeadRoom(memory, count, asked, depth);
  const raise = memory.take(room.columns);
  memory.numbers.fill(0, raise / 4, raise / 4 + asked).fill(UNWANTED, raise / 4 + asked, raise / 4 + room.columns);
  for (let head = 0; head < heads; head++) {
    const from = (part: Part, index: number): number => part.at + index * part.stride + head * depth;
    for (let i = 0; i < count; i++) room.setQuery(i, from(parts.queries, i));
    for (let i = 0; i < asked; i++) {
      room.setKey(i, from(parts.keys, i), 1 / Math.sqrt(depth));
      room.setValue(i, from(parts.values, i));
    }
    room.mix(simd, raise, 0);
    for (let i = 0; i < count; i++) memory.numbers.copyWithin(from(parts.out, i), room.result / 4 + i * depth, room.result / 4 + (i + 1) * depth);
  }
  memory.give(raise, room.columns);
  room.give();
}

/** What a window's heads add to a score by how far apart the two pixels are, for every pair of pixels. */
export function raisedByDistance(memory: WasmMemory, bias: Float32Array, { heads, size }: Windows): number {
  const pixels = size * size;
  const columns = roundUp(pixels);
  const at = memory.take(heads * pixels * columns);
  const { numbers } = memory;
  numbers.fill(UNWANTED, at / 4, at / 4 + heads * pixels * columns);
  for (let head = 0; head < heads; head++) for (let a = 0; a < pixels; a++) for (let b = 0; b < pixels; b++) {
    const down = Math.abs(Math.floor(a / size) - Math.floor(b / size));
    const across = Math.abs((a % size) - (b % size));
    numbers[at / 4 + (head * pixels + a) * columns + b] = bias[head * pixels + down * size + across] ?? 0;
  }
  return at;
}

const DEPTH = 32;

/** `from` holds the filled-up picture with queries, keys and values of each head; `to` the picture itself, heads side by side. */
export function attendWindows(simd: SimdKernels, memory: WasmMemory, from: number, to: number, windows: Windows, raise: number, firstWinRow = 0): void {
  const { heads, size, width, height } = windows;
  const pixels = size * size;
  const room = new HeadRoom(memory, pixels, pixels, DEPTH);
  const filled = Math.ceil(width / size) * size;
  const channels = heads * DEPTH * 3;
  for (let top = firstWinRow * size; top < height; top += size) for (let left = 0; left < filled; left += size) for (let head = 0; head < heads; head++) {
    for (let i = 0; i < pixels; i++) {
      const pixel = from + ((top + Math.floor(i / size)) * filled + left + (i % size)) * channels + head * DEPTH * 3;
      room.setQuery(i, pixel);
      room.setKey(i, pixel + DEPTH, 1 / Math.sqrt(DEPTH));
      room.setValue(i, pixel + DEPTH * 2);
    }
    room.mix(simd, raise + head * pixels * room.columns * 4, room.columns * 4);
    for (let i = 0; i < pixels; i++) {
      const x = left + (i % size);
      const y = top + Math.floor(i / size);
      if (x >= width || y >= height) continue;
      memory.numbers.copyWithin(to + (y * width + x) * heads * DEPTH + head * DEPTH, room.result / 4 + i * DEPTH, room.result / 4 + (i + 1) * DEPTH);
    }
  }
  room.give();
}
