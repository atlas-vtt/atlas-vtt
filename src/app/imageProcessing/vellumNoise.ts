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

/**
 * One box blur of `source` along its rows and one along its columns into `into`, by `between`. The columns are blurred side
 * by side, a row at a time, each with a running sum of its own: read one after another they would miss the cache at every pixel.
 */
function boxBlur(source: Float32Array, between: Float32Array, into: Float32Array, side: number, radius: number, sums: Float64Array): void {
  const width = 2 * radius + 1;
  const last = side - 1;
  for (let line = 0; line < side; line++) {
    const row = line * side;
    let sum = 0;
    for (let offset = -radius; offset <= radius; offset++) sum += source[row + Math.min(last, Math.max(0, offset))]!;
    for (let step = 0; step < side; step++) {
      between[row + step] = sum / width;
      const next = step + radius + 1;
      const gone = step - radius;
      sum += source[row + (next > last ? last : next)]! - source[row + (gone < 0 ? 0 : gone)]!;
    }
  }
  sums.fill(0);
  for (let offset = -radius; offset <= radius; offset++) {
    const row = Math.min(last, Math.max(0, offset)) * side;
    for (let x = 0; x < side; x++) sums[x] = sums[x]! + between[row + x]!;
  }
  for (let step = 0; step < side; step++) {
    const row = step * side;
    const next = Math.min(last, step + radius + 1) * side;
    const gone = Math.max(0, step - radius) * side;
    for (let x = 0; x < side; x++) {
      const sum = sums[x]!;
      into[row + x] = sum / width;
      sums[x] = sum + (between[next + x]! - between[gone + x]!);
    }
  }
}

/** `values` (a `side` square) blurred by about `sigma` pixels: three box blurs along each axis, edges clamped. */
export function blurred(values: Float32Array, side: number, sigma: number): Float32Array {
  const radius = Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2);
  if (radius < 1) return values;
  const between = new Float32Array(values.length);
  const result = new Float32Array(values.length);
  const sums = new Float64Array(side);
  boxBlur(values, between, result, side, radius, sums);
  // Its columns are written only once all its rows are read.
  for (let round = 1; round < 3; round++) boxBlur(result, between, result, side, radius, sums);
  return result;
}

/** `values` blurred by a true Gaussian of `sigma` pixels, for spreads too small for box blurs. */
function gaussianBlurred(values: Float32Array, side: number, sigma: number): Float32Array {
  const radius = Math.max(1, Math.ceil(3 * sigma));
  const kernel = Float32Array.from({ length: 2 * radius + 1 }, (_, index) => Math.exp(-((index - radius) ** 2) / (2 * sigma * sigma)));
  const total = kernel.reduce((sum, value) => sum + value, 0);
  const taps = kernel.length;
  const last = side - 1;
  const rows = new Float32Array(values.length);
  // A line with its two ends drawn out by the radius, so no tap asks where the edge is.
  const line = new Float32Array(side + 2 * radius);
  for (let y = 0; y < side; y++) {
    const row = y * side;
    line.fill(values[row]!, 0, radius);
    line.set(values.subarray(row, row + side), radius);
    line.fill(values[row + last]!, radius + side);
    for (let x = 0; x < side; x++) {
      let sum = 0;
      for (let tap = 0; tap < taps; tap++) sum += line[x + tap]! * kernel[tap]!;
      rows[row + x] = sum / total;
    }
  }
  const result = new Float32Array(values.length);
  const sums = new Float64Array(side);
  for (let y = 0; y < side; y++) {
    sums.fill(0);
    for (let tap = 0; tap < taps; tap++) {
      const row = Math.min(last, Math.max(0, y + tap - radius)) * side;
      const weight = kernel[tap]!;
      for (let x = 0; x < side; x++) sums[x] = sums[x]! + rows[row + x]! * weight;
    }
    for (let x = 0; x < side; x++) result[y * side + x] = sums[x]! / total;
  }
  return result;
}

/** Value noise as the bake makes it: `cells` × `cells` random values resized to a `side` square by bicubic, blurred by a third of a cell. */
function valueNoise(random: () => number, cells: number, side: number): Float32Array {
  const grid = new Float32Array(cells * cells);
  for (let cell = 0; cell < grid.length; cell++) grid[cell] = random();
  const { at, weight } = cubicTaps(cells, side);
  const rows = new Float32Array(cells * side);
  for (let y = 0; y < cells; y++) {
    const line = y * cells;
    for (let x = 0; x < side; x++) {
      const tap = x * 4;
      rows[y * side + x] = grid[line + at[tap]!]! * weight[tap]! + grid[line + at[tap + 1]!]! * weight[tap + 1]! + grid[line + at[tap + 2]!]! * weight[tap + 2]! + grid[line + at[tap + 3]!]! * weight[tap + 3]!;
    }
  }
  const field = new Float32Array(side * side);
  for (let y = 0; y < side; y++) {
    const tap = y * 4;
    const [a, b, c, d] = [at[tap]! * side, at[tap + 1]! * side, at[tap + 2]! * side, at[tap + 3]! * side];
    const [wa, wb, wc, wd] = [weight[tap]!, weight[tap + 1]!, weight[tap + 2]!, weight[tap + 3]!];
    for (let x = 0; x < side; x++) field[y * side + x] = rows[a + x]! * wa + rows[b + x]! * wb + rows[c + x]! * wc + rows[d + x]! * wd;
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
    for (let index = 0; index < total.length; index++) total[index] = total[index]! + layer[index]! * amplitude;
    norm += amplitude;
  }
  for (let index = 0; index < total.length; index++) total[index] = total[index]! / norm;
  return total;
}

/** `values` moved to mean 0 and spread 1. */
export function normalised(values: Float32Array): Float32Array {
  const { length } = values;
  let sum = 0;
  for (let index = 0; index < length; index++) sum += values[index]!;
  const mean = sum / length;
  let squares = 0;
  for (let index = 0; index < length; index++) squares += (values[index]! - mean) ** 2;
  const spread = Math.sqrt(squares / length) || 1;
  const result = new Float32Array(length);
  for (let index = 0; index < length; index++) result[index] = (values[index]! - mean) / spread;
  return result;
}

/** Reads a `side` square field bilinearly at (x, y) in its pixels, clamped at the border, as the bake reads one through a warp. */
export function sample(field: Float32Array, side: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const last = side - 1;
  const left = Math.min(last, Math.max(0, x0));
  const right = Math.min(last, Math.max(0, x0 + 1));
  const above = Math.min(last, Math.max(0, y0)) * side;
  const below = Math.min(last, Math.max(0, y0 + 1)) * side;
  return (field[above + left]! * (1 - fx) + field[above + right]! * fx) * (1 - fy) + (field[below + left]! * (1 - fx) + field[below + right]! * fx) * fy;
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
      const qx = warpX[index]! - 0.5;
      const qy = warpY[index]! - 0.5;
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
  const white = new Float32Array(size * size);
  for (let index = 0; index < white.length; index++) white[index] = random();
  const sigma = PORE_SIGMA * size;
  const pores = normalised(gaussianBlurred(white, size, Math.max(0.5, sigma)));
  const shrink = Math.max(1, BAKE_WINDOW / size);
  const kept = 1 / Math.sqrt(1 + (shrink * shrink) / (4 * Math.PI * (PORE_SIGMA * BAKE_WINDOW) ** 2));
  for (let index = 0; index < pores.length; index++) pores[index] = pores[index]! * kept;
  return pores;
}
