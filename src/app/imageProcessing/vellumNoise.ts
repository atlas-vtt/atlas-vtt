/**
 * The noise the vellum's skin is made of, as the bake that made the approved look makes it
 * (`token-bakes/cairn/bake_tokens.py`): value noise resized by bicubic and blurred by a third of a
 * cell, octaves of it, clouds read through a warp, streaks along the ridges of another, and pores of
 * blurred white noise. Pure: it fills arrays, in a worker and in tests alike.
 */

/** Keys' cubic with a = -0.5, the weights of a bicubic resize. */
function cubic(t: number): number {
  const x = Math.abs(t);
  if (x <= 1) return 1.5 * x ** 3 - 2.5 * x ** 2 + 1;
  return x < 2 ? -0.5 * x ** 3 + 2.5 * x ** 2 - 4 * x + 2 : 0;
}

/** For each of `side` output pixels, the four source cells of a bicubic resize from `cells` and their weights. */
function cubicTaps(cells: number, side: number): { at: Int32Array; weight: Float32Array } {
  const at = new Int32Array(side * 4);
  const weight = new Float32Array(side * 4);
  for (let index = 0; index < side; index++) {
    const source = ((index + 0.5) * cells) / side - 0.5;
    const first = Math.floor(source) - 1;
    let sum = 0;
    for (let tap = 0; tap < 4; tap++) {
      const w = cubic(source - (first + tap));
      at[index * 4 + tap] = Math.min(cells - 1, Math.max(0, first + tap));
      weight[index * 4 + tap] = w;
      sum += w;
    }
    for (let tap = 0; tap < 4; tap++) weight[index * 4 + tap] = (weight[index * 4 + tap] ?? 0) / sum;
  }
  return { at, weight };
}

/** `values` (a `side` square) blurred by about `sigma` pixels: three box blurs along each axis, edges clamped. */
export function blurred(values: Float32Array, side: number, sigma: number): Float32Array {
  const radius = Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2);
  if (radius < 1) return values;
  let current = values;
  const pass = (source: Float32Array, horizontal: boolean): Float32Array => {
    const result = new Float32Array(source.length);
    const width = 2 * radius + 1;
    for (let line = 0; line < side; line++) {
      const at = (step: number): number => {
        const clamped = Math.min(side - 1, Math.max(0, step));
        return source[horizontal ? line * side + clamped : clamped * side + line] ?? 0;
      };
      let sum = 0;
      for (let offset = -radius; offset <= radius; offset++) sum += at(offset);
      for (let step = 0; step < side; step++) {
        result[horizontal ? line * side + step : step * side + line] = sum / width;
        sum += at(step + radius + 1) - at(step - radius);
      }
    }
    return result;
  };
  for (let round = 0; round < 3; round++) current = pass(pass(current, true), false);
  return current;
}

/** `values` blurred by a true Gaussian of `sigma` pixels, for spreads too small for box blurs. */
function gaussianBlurred(values: Float32Array, side: number, sigma: number): Float32Array {
  const radius = Math.max(1, Math.ceil(3 * sigma));
  const kernel = Float32Array.from({ length: 2 * radius + 1 }, (_, index) => Math.exp(-((index - radius) ** 2) / (2 * sigma * sigma)));
  const total = kernel.reduce((sum, value) => sum + value, 0);
  const pass = (source: Float32Array, horizontal: boolean): Float32Array => {
    const result = new Float32Array(source.length);
    for (let line = 0; line < side; line++) {
      for (let step = 0; step < side; step++) {
        let sum = 0;
        for (let offset = -radius; offset <= radius; offset++) {
          const clamped = Math.min(side - 1, Math.max(0, step + offset));
          sum += (source[horizontal ? line * side + clamped : clamped * side + line] ?? 0) * (kernel[offset + radius] ?? 0);
        }
        result[horizontal ? line * side + step : step * side + line] = sum / total;
      }
    }
    return result;
  };
  return pass(pass(values, true), false);
}

/** Value noise as the bake makes it: `cells` × `cells` random values resized to a `side` square by bicubic, blurred by a third of a cell. */
function valueNoise(random: () => number, cells: number, side: number): Float32Array {
  const grid = Float32Array.from({ length: cells * cells }, random);
  const { at, weight } = cubicTaps(cells, side);
  const rows = new Float32Array(cells * side);
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < side; x++) {
      let sum = 0;
      for (let tap = 0; tap < 4; tap++) sum += (grid[y * cells + (at[x * 4 + tap] ?? 0)] ?? 0) * (weight[x * 4 + tap] ?? 0);
      rows[y * side + x] = sum;
    }
  }
  const field = new Float32Array(side * side);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      let sum = 0;
      for (let tap = 0; tap < 4; tap++) sum += (rows[(at[y * 4 + tap] ?? 0) * side + x] ?? 0) * (weight[y * 4 + tap] ?? 0);
      field[y * side + x] = sum;
    }
  }
  return blurred(field, side, side / cells / 3);
}

/** Octaves of value noise on a `side` square, each twice as fine and half as strong; about [0, 1]. */
export function fractalNoise(random: () => number, side: number, base: number, octaves = 5): Float32Array {
  const total = new Float32Array(side * side);
  let norm = 0;
  for (let octave = 0; octave < octaves; octave++) {
    const layer = valueNoise(random, base * 2 ** octave, side);
    const amplitude = 0.5 ** octave;
    for (let index = 0; index < total.length; index++) total[index] = (total[index] ?? 0) + (layer[index] ?? 0) * amplitude;
    norm += amplitude;
  }
  return total.map((value) => value / norm);
}

/** `values` moved to mean 0 and spread 1. */
export function normalised(values: Float32Array): Float32Array {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  const spread = Math.sqrt(variance) || 1;
  return values.map((value) => (value - mean) / spread);
}

/** Reads a `side` square field bilinearly at (x, y) in its pixels, clamped at the border, as the bake reads one through a warp. */
export function sample(field: Float32Array, side: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (cx: number, cy: number): number => field[Math.min(side - 1, Math.max(0, cy)) * side + Math.min(side - 1, Math.max(0, cx))] ?? 0;
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
}

/**
 * The whole skin's clouds and soft streaks on a `side` grid, each moved to mean 0 and spread 1: clouds read through a
 * warp of two other noises, streaks the ridges of a fourth read through the same warp turned, blurred by 1/256 of the skin.
 */
export function skinFields(random: () => number, side: number): { clouds: Float32Array; streaks: Float32Array } {
  const warpX = fractalNoise(random, side, 3);
  const warpY = fractalNoise(random, side, 3);
  const cloudNoise = fractalNoise(random, side, 3);
  const ridgeNoise = fractalNoise(random, side, 2);
  const clouds = new Float32Array(side * side);
  const ridges = new Float32Array(side * side);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const index = y * side + x;
      const qx = (warpX[index] ?? 0.5) - 0.5;
      const qy = (warpY[index] ?? 0.5) - 0.5;
      clouds[index] = sample(cloudNoise, side, x + qx * side * 0.22, y + qy * side * 0.22);
      const ridge = sample(ridgeNoise, side, x + qy * side * 0.35, y + qx * side * 0.35);
      ridges[index] = Math.max(0, 1 - Math.abs(ridge * 2 - 1)) ** 7;
    }
  }
  return { clouds: normalised(clouds), streaks: normalised(blurred(ridges, side, side / 256)) };
}

/** The bake's pores: white noise blurred by 1.8 pixels of a token 1,024 pixels wide, moved to spread 1 there. */
const PORE_SIGMA = 1.8 / 1024;
/** Pixels at which a token's pores begin to be lost in its own resize: a bake smaller than 1,024 averages them. */
const BAKE_WINDOW = 1024;

/**
 * Pores for a token `size` pixels wide, as the bake's are once its window of 1,024 pixels is resized to the token: the
 * blur of its skin and the averaging of its resize, which takes strength from pores finer than the token's pixels.
 */
export function poreField(random: () => number, size: number): Float32Array {
  const white = Float32Array.from({ length: size * size }, random);
  const sigma = PORE_SIGMA * size;
  const pores = normalised(gaussianBlurred(white, size, Math.max(0.5, sigma)));
  const shrink = Math.max(1, BAKE_WINDOW / size);
  const kept = 1 / Math.sqrt(1 + (shrink * shrink) / (4 * Math.PI * (PORE_SIGMA * BAKE_WINDOW) ** 2));
  return pores.map((value) => value * kept);
}
