import {
  abs, add, addInts, advance, assemble, div, floats, get, int, ints, load, loadSplat, max, min, minus, mul, nearest,
  plus, set, shiftLeft, store, sub, times, toInts, whileBelow, withSignOf, type Code, type KernelFunction,
} from './assembler';

/** The network's inner loops in WebAssembly SIMD, four numbers at a time. Addresses and strides are in bytes. */

/** Outputs computed together: two vectors, so four rows of them and their factors fit the sixteen registers of x64. */
export const PANEL = 8;
const LANES = 16;
const PANEL_BYTES = PANEL * 4;

export interface SimdKernels {
  /**
   * Rows times weights, plus bias. `panels` holds eight outputs at a time: their eight biases, then for each input the
   * eight weights. The length of a row is a multiple of four numbers.
   */
  multiply(rows: number, count: number, rowBytes: number, panels: number, panelsEnd: number, out: number, outStride: number): void;
  /** A 3×3 filter for each channel along a row of `count` pixels; the weights lie by four channels: bias, then the nine. */
  filterRow(above: number, middle: number, below: number, count: number, step: number, pixelBytes: number, weights: number, out: number): void;
  gelu(from: number, end: number): void;
  relu(from: number, end: number): void;
  sum(a: number, b: number, out: number, end: number): void;
  /** Turns each row of scores, raised by its row of `raise`, into shares of one. `scratch` is sixteen bytes. */
  softmax(row: number, end: number, stride: number, raise: number, raiseStep: number, scratch: number): void;
}

const multiply = ((): KernelFunction => {
  const [rows, count, rowBytes, panels, panelsEnd, out, outStride, row, to, done, weights, end] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
  const inputs = [12, 13, 14, 15];
  const totals = [16, 17, 18, 19, 20, 21, 22, 23];
  const [first, second, factor] = [24, 25, 26] as const;
  const together = (height: number): Code => {
    const lines = Array.from({ length: height }, (_, line) => line);
    const input = (index: number): number => inputs[index] ?? 0;
    const total = (index: number): number => totals[index] ?? 0;
    const step = (offset: number): Code => [
      ...set(first, load(get(weights), offset * PANEL_BYTES)),
      ...set(second, load(get(weights), offset * PANEL_BYTES + LANES)),
      ...lines.flatMap((line) => [
        ...set(factor, loadSplat(get(input(line)), offset * 4)),
        ...set(total(line * 2), add(get(total(line * 2)), mul(get(factor), get(first)))),
        ...set(total(line * 2 + 1), add(get(total(line * 2 + 1)), mul(get(factor), get(second)))),
      ]),
    ];
    return [
      ...lines.flatMap((line) => [
        ...set(total(line * 2), load(get(panels))),
        ...set(total(line * 2 + 1), load(get(panels), LANES)),
        ...set(input(line), line === 0 ? get(row) : plus(get(input(line - 1)), get(rowBytes))),
      ]),
      ...set(weights, plus(get(panels), int(PANEL_BYTES))),
      ...set(end, plus(get(row), get(rowBytes))),
      ...whileBelow(input(0), get(end), [
        ...[0, 1, 2, 3].flatMap(step),
        ...advance(weights, int(4 * PANEL_BYTES)),
        ...lines.flatMap((line) => advance(input(line), int(16))),
      ]),
      ...lines.flatMap((line) => {
        const target = plus(get(to), times(get(outStride), int(line)));
        return [...store(target, get(total(line * 2))), ...store(target, get(total(line * 2 + 1)), LANES)];
      }),
      ...advance(row, times(get(rowBytes), int(height))),
      ...advance(to, times(get(outStride), int(height))),
      ...advance(done, int(height)),
    ];
  };
  return {
    name: 'multiply', parameters: 7, integers: 9, vectors: 11,
    body: whileBelow(panels, get(panelsEnd), [
      ...set(row, get(rows)),
      ...set(to, get(out)),
      ...set(done, int(0)),
      ...whileBelow(done, minus(get(count), int(3)), together(4)),
      ...whileBelow(done, get(count), together(1)),
      ...advance(panels, plus(int(PANEL_BYTES), times(get(rowBytes), int(PANEL)))),
      ...advance(out, int(PANEL_BYTES)),
    ]),
  };
})();

const filterRow = ((): KernelFunction => {
  const [above, middle, below, count, step, pixelBytes, weights, out, done, channel, weight, total] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
  const products = [above, middle, below].flatMap((line, y) => [0, 1, 2].map((x) => {
    const pixel = plus(plus(get(line), get(channel)), times(get(pixelBytes), int(x)));
    return set(total, add(get(total), mul(load(pixel), load(get(weight), (1 + y * 3 + x) * LANES))));
  }));
  return {
    name: 'filterRow', parameters: 8, integers: 3, vectors: 1,
    body: [...set(done, int(0)), ...whileBelow(done, get(count), [
      ...set(channel, int(0)),
      ...set(weight, get(weights)),
      ...whileBelow(channel, get(pixelBytes), [
        ...set(total, load(get(weight))),
        ...products.flat(),
        ...store(get(out), get(total)),
        ...advance(out, int(LANES)),
        ...advance(weight, int(10 * LANES)),
        ...advance(channel, int(LANES)),
      ]),
      ...[above, middle, below].flatMap((line) => advance(line, get(step))),
      ...advance(done, int(1)),
    ])],
  };
})();

const horner = (x: Code, coefficients: readonly number[]): Code => coefficients.slice(1).reduce<Code>((sum, next) => add(mul(sum, x), floats(next)), floats(coefficients[0] ?? 0));

/** e to the power of `value`, to about a tenth of a millionth; `whole` and `rest` are vectors it may use. */
function exponential(value: Code, whole: number, rest: number): Code {
  const LN2_HIGH = 0.693359375;
  const LN2_LOW = -2.12194440e-4;
  return [
    ...set(rest, min(max(value, floats(-87)), floats(87))),
    ...set(whole, nearest(mul(get(rest), floats(Math.LOG2E)))),
    ...set(rest, sub(sub(get(rest), mul(get(whole), floats(LN2_HIGH))), mul(get(whole), floats(LN2_LOW)))),
    ...mul(horner(get(rest), [1 / 720, 1 / 120, 1 / 24, 1 / 6, 0.5, 1, 1]), shiftLeft(addInts(toInts(get(whole)), ints(127)), 23)),
  ];
}

/** x·Φ(x), with the error function of Abramowitz and Stegun 7.1.26, as the shaders have it. */
const gelu = ((): KernelFunction => {
  const [from, end, x, z, t, whole, rest, tail] = [0, 1, 2, 3, 4, 5, 6, 7] as const;
  return {
    name: 'gelu', parameters: 2, integers: 0, vectors: 6,
    body: whileBelow(from, get(end), [
      ...set(x, load(get(from))),
      ...set(z, mul(abs(get(x)), floats(Math.SQRT1_2))),
      ...set(t, div(floats(1), add(floats(1), mul(get(z), floats(0.3275911))))),
      ...set(tail, exponential(sub(floats(0), mul(get(z), get(z))), whole, rest)),
      ...set(tail, mul(mul(get(tail), get(t)), horner(get(t), [1.061405429, -1.453152027, 1.421413741, -0.284496736, 0.254829592]))),
      ...store(get(from), mul(mul(get(x), floats(0.5)), add(floats(1), withSignOf(sub(floats(1), get(tail)), get(x))))),
      ...advance(from, int(LANES)),
    ]),
  };
})();

const relu: KernelFunction = {
  name: 'relu', parameters: 2, integers: 0, vectors: 0,
  body: whileBelow(0, get(1), [...store(get(0), max(load(get(0)), floats(0))), ...advance(0, int(LANES))]),
};

const sum: KernelFunction = {
  name: 'sum', parameters: 4, integers: 0, vectors: 0,
  body: whileBelow(2, get(3), [...store(get(2), add(load(get(0)), load(get(1)))), ...[0, 1, 2].flatMap((local) => advance(local, int(LANES)))]),
};

const softmax = ((): KernelFunction => {
  const [row, end, stride, raise, raiseStep, scratch, cell, cellEnd, raised, top, total, value, whole, rest] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] as const;
  const acrossLanes = (local: number, join: (a: Code, b: Code) => Code): Code => [
    ...store(get(scratch), get(local)),
    ...set(local, [0, 4, 8, 12].map((offset) => loadSplat(get(scratch), offset)).reduce(join)),
  ];
  const alongRow = (body: Code): Code => [...set(cell, get(row)), ...whileBelow(cell, get(cellEnd), [...body, ...advance(cell, int(LANES))])];
  return {
    name: 'softmax', parameters: 6, integers: 3, vectors: 5,
    body: whileBelow(row, get(end), [
      ...set(cellEnd, plus(get(row), get(stride))),
      ...set(raised, get(raise)),
      ...set(top, floats(-1e30)),
      ...alongRow([
        ...set(value, add(load(get(cell)), load(get(raised)))),
        ...store(get(cell), get(value)),
        ...set(top, max(get(top), get(value))),
        ...advance(raised, int(LANES)),
      ]),
      ...acrossLanes(top, max),
      ...set(total, floats(0)),
      ...alongRow([
        ...set(value, exponential(sub(load(get(cell)), get(top)), whole, rest)),
        ...store(get(cell), get(value)),
        ...set(total, add(get(total), get(value))),
      ]),
      ...acrossLanes(total, add),
      ...alongRow(store(get(cell), div(load(get(cell)), get(total)))),
      ...advance(raise, get(raiseStep)),
      ...set(row, get(cellEnd)),
    ]),
  };
})();

/** The compiled kernels working on `memory`, or an error where the engine knows no SIMD. */
export async function simdKernels(memory: WebAssembly.Memory): Promise<SimdKernels> {
  const { instance } = await WebAssembly.instantiate(assemble([multiply, filterRow, gelu, relu, sum, softmax]), { env: { memory } });
  return instance.exports as unknown as SimdKernels;
}
