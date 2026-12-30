import type { Rect } from '../../../geometry/rect';
import type { FigureModel } from './figureModel';
import { GRID } from './imageEncoder';
import { placeInWaves, VECTOR } from './positions';

export interface HintPoint {
  readonly x: number;
  readonly y: number;
  readonly figure: boolean;
}

/** What the network is told of the figure, in pixels of its own picture (0 to `INPUT_SIZE`). */
export interface Hints {
  readonly points: readonly HintPoint[];
  readonly box: Rect | null;
  /** The figure as found so far: a logit for each of `MASK_SIZE` × `MASK_SIZE` pixels. */
  readonly mask: Float32Array | null;
}

/** The masks the network takes and gives have four pixels to each pixel of its grid. */
export const MASK_SIZE = GRID * 4;

/** The network's own vectors come before the hints: one for its judgement, four for its masks, one for the finer mask. */
const OWN_VECTORS = 6;
export const FIRST_MASK = 1;
export const FINE_MASK = 5;

export function hintVectors(model: FigureModel): (hints: Hints) => Float32Array {
  const own = model.vector('tokens');
  // Rows: background point, figure point, the box's two corners, and the one that says there is no box.
  const kinds = model.vector('hints');
  const place = placeInWaves(model);
  return ({ points, box }) => {
    const places = points.map(({ x, y, figure }) => ({ x, y, kind: figure ? 1 : 0 }));
    if (box) places.push({ x: box[0], y: box[1], kind: 2 }, { x: box[2], y: box[3], kind: 3 });
    const vectors = new Float32Array((OWN_VECTORS + places.length + (box ? 0 : 1)) * VECTOR);
    vectors.set(own);
    places.forEach(({ x, y, kind }, index) => {
      const at = (OWN_VECTORS + index) * VECTOR;
      place(x + 0.5, y + 0.5, vectors, at);
      for (let i = 0; i < VECTOR; i++) vectors[at + i] = (vectors[at + i] ?? 0) + (kinds[kind * VECTOR + i] ?? 0);
    });
    if (!box) vectors.set(kinds.subarray(4 * VECTOR, 5 * VECTOR), vectors.length - VECTOR);
    return vectors;
  };
}

const FOLDED = 4;

/** x·Φ(x) by the error function of Abramowitz and Stegun 7.1.26, as the kernels have it. */
function gelu(x: number): number {
  const z = Math.abs(x) * Math.SQRT1_2;
  const t = 1 / (1 + 0.3275911 * z);
  const tail = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return (x / 2) * (1 + Math.sign(x) * (1 - tail));
}

/**
 * The first layer of the network's reading of a mask, two pixels by two becoming four numbers, laid out for the
 * second: for each pixel of the grid the sixteen numbers of its four by four pixels.
 */
export function foldedMask(model: FigureModel): (mask: Float32Array) => Float32Array {
  const { steps, scale, bias } = model.matrix('mask.0');
  const stretch = model.vector('mask.1.weight');
  const shift = model.vector('mask.1.bias');
  return (mask) => {
    const folded = new Float32Array(GRID * GRID * 16);
    const four = new Float32Array(FOLDED);
    const half = MASK_SIZE / 2;
    for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
      const corner = (y * MASK_SIZE + x) * 2;
      const pixels = [mask[corner] ?? 0, mask[corner + 1] ?? 0, mask[corner + MASK_SIZE] ?? 0, mask[corner + MASK_SIZE + 1] ?? 0];
      let mean = 0;
      for (let row = 0; row < FOLDED; row++) {
        let sum = 0;
        for (let i = 0; i < 4; i++) sum += (steps[row * 4 + i] ?? 0) * (pixels[i] ?? 0);
        four[row] = sum * (scale[row] ?? 0) + (bias[row] ?? 0);
        mean += (four[row] ?? 0) / FOLDED;
      }
      let variance = 0;
      for (const value of four) variance += (value - mean) ** 2 / FOLDED;
      const deviation = Math.sqrt(variance + 1e-6);
      const at = ((y >> 1) * GRID + (x >> 1)) * 16 + ((y & 1) * 2 + (x & 1)) * FOLDED;
      for (let row = 0; row < FOLDED; row++) folded[at + row] = gelu((((four[row] ?? 0) - mean) / deviation) * (stretch[row] ?? 0) + (shift[row] ?? 0));
    }
    return folded;
  };
}
