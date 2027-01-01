import { describe, expect, it } from 'vitest';
import { PANEL, simdKernels, type SimdKernels } from '../../../src/cutOut/figure/wasm/simdKernels';

/** The assembled kernels against the same sums written out in plain numbers. */

const memory = new WebAssembly.Memory({ initial: 32 });
const floats = new Float32Array(memory.buffer);
const kernels: SimdKernels = await simdKernels(memory);

let state = 7;
const random = (): number => {
  state = (state * 1103515245 + 12345) % 2147483648;
  return (state / 2147483648) * 2 - 1;
};
const fill = (at: number, count: number, scale = 1): void => {
  for (let i = 0; i < count; i++) floats[at + i] = random() * scale;
};
const near = (actual: number, expected: number, within: number): void => expect(Math.abs(actual - expected)).toBeLessThan(within);

/** The error function by its series, exact to double precision for the arguments used here. */
function erf(z: number): number {
  let term = z;
  let total = z;
  for (let n = 1; n < 120; n++) {
    term *= (-z * z) / n;
    total += term / (2 * n + 1);
  }
  return (2 / Math.sqrt(Math.PI)) * total;
}

describe('the SIMD kernels', () => {
  it.each([1, 3, 4, 7])('multiply %i rows by two panels of weights', (count) => {
    const inputs = 12;
    const [rows, panels, out] = [0, 4096, 16384];
    const panel = PANEL * (inputs + 1);
    fill(rows, count * inputs);
    fill(panels, panel * 2);
    kernels.multiply(rows * 4, count, inputs * 4, panels * 4, (panels + panel * 2) * 4, out * 4, PANEL * 2 * 4);
    for (let row = 0; row < count; row++) for (let output = 0; output < PANEL * 2; output++) {
      const from = panels + Math.floor(output / PANEL) * panel;
      let expected = floats[from + (output % PANEL)] ?? 0;
      for (let input = 0; input < inputs; input++) expected += (floats[rows + row * inputs + input] ?? 0) * (floats[from + PANEL * (input + 1) + (output % PANEL)] ?? 0);
      near(floats[out + row * PANEL * 2 + output] ?? NaN, expected, 1e-5);
    }
  });

  it.each([1, 2])('filters a row of pixels, every channel by itself, %i pixels a step', (step) => {
    const channels = 8;
    const [above, middle, below, weights, out] = [0, 1024, 2048, 4096, 8192];
    for (const line of [above, middle, below]) fill(line, 16 * channels);
    fill(weights, 10 * channels);
    kernels.filterRow(above * 4, middle * 4, below * 4, 5, step * channels * 4, channels * 4, weights * 4, out * 4);
    for (let pixel = 0; pixel < 5; pixel++) for (let channel = 0; channel < channels; channel++) {
      const own = weights + Math.floor(channel / 4) * 40 + (channel % 4);
      let expected = floats[own] ?? 0;
      [above, middle, below].forEach((line, y) => {
        for (let x = 0; x < 3; x++) expected += (floats[line + (pixel * step + x) * channels + channel] ?? 0) * (floats[own + (1 + y * 3 + x) * 4] ?? 0);
      });
      near(floats[out + pixel * channels + channel] ?? NaN, expected, 1e-5);
    }
  });

  it('bends numbers as the exact GELU does, far from zero too', () => {
    const inputs = [-40, -6, -3.5, -2, -1, -0.3, -1e-4, 0, 1e-4, 0.3, 1, 2, 3.5, 5, 6, 40];
    floats.set(inputs);
    kernels.gelu(0, inputs.length * 4);
    inputs.forEach((x, i) => near(floats[i] ?? NaN, Math.abs(x) > 5.5 ? Math.max(0, x) : (x / 2) * (1 + erf(x / Math.SQRT2)), 2e-6));
  });

  it('shares each row out to one, raised by its bias, whatever the size of the scores', () => {
    const [rows, raise, scratch] = [0, 256, 512];
    const scores = [[1, 2, 3, 4, 5, -6, 7, 0], [300, 299, -300, 0, 0, 0, 0, 0]];
    const bias = [0.5, 0, 0, -1, 0, 0, 0, -1e30];
    floats.set(scores.flat(), rows);
    floats.set(bias, raise);
    kernels.softmax(0, 64, 32, raise * 4, 0, scratch * 4);
    scores.forEach((row, line) => {
      const raised = row.map((score, i) => score + (bias[i] ?? 0));
      const top = Math.max(...raised);
      const total = raised.reduce((sum, score) => sum + Math.exp(score - top), 0);
      raised.forEach((score, i) => near(floats[line * 8 + i] ?? NaN, Math.exp(score - top) / total, 2e-6));
    });
  });

  it('adds and cuts off below zero', () => {
    floats.set([1, -2, 3, -4, 5, 5, 5, 5]);
    kernels.sum(0, 16, 32, 48);
    kernels.relu(0, 16);
    expect(Array.from(floats.subarray(0, 4))).toEqual([1, 0, 3, 0]);
    expect(Array.from(floats.subarray(8, 12))).toEqual([6, 3, 8, 1]);
  });
});
