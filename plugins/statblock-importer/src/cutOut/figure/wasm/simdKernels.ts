import {
  abs, add, addInts, advance, assemble, div, floats, get, int, ints, load, loadSplat, max, min, minus, mul, nearest,
  plus, set, shiftLeft, sqrt, store, sub, times, toInts, whileBelow, withSignOf, type Code, type KernelFunction,
} from './assembler';

/** The network's inner loops in WebAssembly SIMD, four numbers at a time. Addresses and strides are in bytes. */

/** Outputs computed together: two vectors, so six rows of them and their weights fit the sixteen registers of x64. */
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
  /** Gathers 3×3 neighbourhoods from three 1-pixel-padded rows into contiguous im2col rows for `multiply`. */
  gatherRow(above: number, middle: number, below: number, count: number, step: number, pixelBytes: number, out: number): void;
  /** Layer-normalises `count` pixels of `pixelBytes` bytes each; `scratch` holds 16 bytes + `1 / channels` at +16. */
  normalise(src: number, count: number, pixelBytes: number, stretch: number, shift: number, out: number, scratch: number): void;
  /** Dot product of `count` pixels of `pixelBytes` bytes against 4 transposed look vectors (`channels × 4`). */
  match4(rows: number, count: number, rowBytes: number, weights: number, out: number): void;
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

const gatherRow = ((): KernelFunction => {
  const [above, middle, below, count, step, pixelBytes, out, done, triple, off] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
  const copyLine = (line: number): Code => [
    ...set(off, int(0)),
    ...whileBelow(off, get(triple), [
      ...store(get(out), load(plus(get(line), get(off)))),
      ...advance(out, int(LANES)),
      ...advance(off, int(LANES)),
    ]),
  ];
  return {
    name: 'gatherRow', parameters: 7, integers: 3, vectors: 0,
    body: [
      ...set(triple, times(get(pixelBytes), int(3))),
      ...set(done, int(0)),
      ...whileBelow(done, get(count), [
        ...copyLine(above),
        ...copyLine(middle),
        ...copyLine(below),
        ...[above, middle, below].flatMap((line) => advance(line, get(step))),
        ...advance(done, int(1)),
      ]),
    ],
  };
})();

const normalise = ((): KernelFunction => {
  const [src, count, pixelBytes, stretch, shift, out, scratch, done, off, vSum, vMean, vVar, vScale, vDiff] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] as const;
  const reduceSum = (local: number): Code => [
    ...store(get(scratch), get(local)),
    ...set(local, [0, 4, 8, 12].map((offset) => loadSplat(get(scratch), offset)).reduce(add)),
  ];
  return {
    name: 'normalise', parameters: 7, integers: 2, vectors: 5,
    body: [
      ...set(done, int(0)),
      ...whileBelow(done, get(count), [
        ...set(vSum, floats(0)),
        ...set(off, int(0)),
        ...whileBelow(off, get(pixelBytes), [
          ...set(vSum, add(get(vSum), load(plus(get(src), get(off))))),
          ...advance(off, int(LANES)),
        ]),
        ...reduceSum(vSum),
        ...set(vMean, mul(get(vSum), loadSplat(get(scratch), 16))),
        ...set(vVar, floats(0)),
        ...set(off, int(0)),
        ...whileBelow(off, get(pixelBytes), [
          ...set(vDiff, sub(load(plus(get(src), get(off))), get(vMean))),
          ...set(vVar, add(get(vVar), mul(get(vDiff), get(vDiff)))),
          ...advance(off, int(LANES)),
        ]),
        ...reduceSum(vVar),
        ...set(vScale, div(floats(1), sqrt(add(mul(get(vVar), loadSplat(get(scratch), 16)), floats(1e-6))))),
        ...set(off, int(0)),
        ...whileBelow(off, get(pixelBytes), [
          ...store(plus(get(out), get(off)), add(mul(mul(sub(load(plus(get(src), get(off))), get(vMean)), get(vScale)), load(plus(get(stretch), get(off)))), load(plus(get(shift), get(off))))),
          ...advance(off, int(LANES)),
        ]),
        ...advance(src, get(pixelBytes)),
        ...advance(out, get(pixelBytes)),
        ...advance(done, int(1)),
      ]),
    ],
  };
})();

const match4 = ((): KernelFunction => {
  const [rows, count, rowBytes, weights, out, done, w, end, in0, in1, in2, in3, t0, t1, t2, t3, wv, fac] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17] as const;
  const inputs = [in0, in1, in2, in3];
  const totals = [t0, t1, t2, t3];
  const batch = (height: number): Code => {
    const lines = Array.from({ length: height }, (_, l) => l);
    return [
      ...lines.flatMap((l) => [
        ...set(totals[l]!, floats(0)),
        ...set(inputs[l]!, l === 0 ? get(rows) : plus(get(inputs[l - 1]!), get(rowBytes))),
      ]),
      ...set(w, get(weights)),
      ...set(end, plus(get(rows), get(rowBytes))),
      ...whileBelow(inputs[0]!, get(end), [
        ...[0, 1, 2, 3].flatMap((offset) => [
          ...set(wv, load(get(w), offset * LANES)),
          ...lines.flatMap((l) => [
            ...set(fac, loadSplat(get(inputs[l]!), offset * 4)),
            ...set(totals[l]!, add(get(totals[l]!), mul(get(fac), get(wv)))),
          ]),
        ]),
        ...advance(w, int(4 * LANES)),
        ...lines.flatMap((l) => advance(inputs[l]!, int(16))),
      ]),
      ...lines.flatMap((l) => store(get(out), get(totals[l]!), l * LANES)),
      ...advance(rows, times(get(rowBytes), int(height))),
      ...advance(out, int(height * LANES)),
      ...advance(done, int(height)),
    ];
  };
  return {
    name: 'match4', parameters: 5, integers: 7, vectors: 6,
    body: [
      ...set(done, int(0)),
      ...whileBelow(done, minus(get(count), int(3)), batch(4)),
      ...whileBelow(done, get(count), batch(1)),
    ],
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

let compiledModule: Promise<WebAssembly.Module> | null = null;

/** Compiled WASM SIMD module shared across all instances and worker threads. */
export function simdModule(): Promise<WebAssembly.Module> {
  compiledModule ??= WebAssembly.compile(assemble([multiply, filterRow, gatherRow, normalise, match4, gelu, relu, sum, softmax]));
  return compiledModule;
}

/** The compiled kernels working on `memory`, or an error where the engine knows no SIMD. */
export async function simdKernels(memory: WebAssembly.Memory, module?: WebAssembly.Module): Promise<SimdKernels> {
  const mod = module ?? (await simdModule());
  const instance = await WebAssembly.instantiate(mod, { env: { memory } });
  return instance.exports as unknown as SimdKernels;
}
