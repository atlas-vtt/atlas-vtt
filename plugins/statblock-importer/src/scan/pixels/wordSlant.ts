import type { GrayImage, Rect } from '../scanTypes';

/**
 * How far a word's letters lean, which tells italic from upright where the recogniser tells
 * neither: the word's ink is sheared back by each lean in turn, and the lean whose shearing stands
 * the upright strokes straightest (the columns of ink most uneven) is the word's. Upright type
 * stands straightest unsheared; italic leans some 10 to 15 degrees.
 */

/** A levelled pixel darker than this is ink. */
const INK_BELOW = 128;
/** Leans tried, as horizontal shift per pixel of height. */
const LEANS = [0, 0.1, 0.15, 0.2, 0.25, 0.3, -0.1] as const;
/** Fewer ink pixels than this lean nowhere a measure can tell. */
const MIN_INK = 60;

/** The lean (shift right per pixel up) that stands the word's strokes straightest; 0 for too little ink. */
export function wordSlant(levelled: GrayImage, box: Rect): number {
  const x0 = Math.max(0, Math.floor(box.x0));
  const y0 = Math.max(0, Math.floor(box.y0));
  const x1 = Math.min(levelled.width, Math.ceil(box.x1));
  const y1 = Math.min(levelled.height, Math.ceil(box.y1));
  const height = y1 - y0;
  if (height < 4 || x1 <= x0) return 0;
  const ink: (readonly [number, number])[] = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) if ((levelled.data[y * levelled.width + x] ?? 255) < INK_BELOW) ink.push([x - x0, y1 - 1 - y]);
  }
  if (ink.length < MIN_INK) return 0;
  const reach = Math.ceil(Math.max(...LEANS.map(Math.abs)) * height);
  let best = 0;
  let bestScore = -1;
  for (const lean of LEANS) {
    const columns = new Float64Array(x1 - x0 + 2 * reach + 1);
    for (const [x, up] of ink) {
      const at = Math.round(x - lean * up) + reach;
      columns[at] = (columns[at] ?? 0) + 1;
    }
    let score = 0;
    for (const count of columns) score += count * count;
    if (score > bestScore) [best, bestScore] = [lean, score];
  }
  return best;
}
