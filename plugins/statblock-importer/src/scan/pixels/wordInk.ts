import type { GrayImage, Rect } from '../scanTypes';

/**
 * What a word's pixels tell of its type where the recogniser tells nothing: how thick its upright
 * strokes are, and whether any of it is dark ink at all. Both are read in the levelled picture
 * (`levels`) the word was recognised in.
 */

/** A levelled pixel darker than this is ink. */
const INK_BELOW = 128;
/** Print has pixels this dark; the texture of a picture the recogniser reads as words has none. */
const DARK_BELOW = 64;
/**
 * A horizontal run of ink longer than this share of the word's height crosses a bar or a serif,
 * not an upright stroke.
 */
const STROKE_SHARE = 0.3;

export interface WordInk {
  /** The mean width of its upright strokes, in pixels; 0 where it has none. */
  readonly stroke: number;
  /** Whether any pixel of it is dark ink. */
  readonly inked: boolean;
}

export function wordInk(levelled: GrayImage, box: Rect): WordInk {
  const x0 = Math.max(0, Math.floor(box.x0));
  const y0 = Math.max(0, Math.floor(box.y0));
  const x1 = Math.min(levelled.width, Math.ceil(box.x1));
  const y1 = Math.min(levelled.height, Math.ceil(box.y1));
  const longest = Math.max(1, STROKE_SHARE * (y1 - y0));
  let inked = false;
  let strokes = 0;
  let strokeLength = 0;
  for (let y = y0; y < y1; y++) {
    let run = 0;
    for (let x = x0; x <= x1; x++) {
      const value = x < x1 ? levelled.data[y * levelled.width + x] ?? 255 : 255;
      if (value < INK_BELOW) {
        run++;
        inked ||= value < DARK_BELOW;
        continue;
      }
      if (run > 0 && run <= longest) {
        strokes++;
        strokeLength += run;
      }
      run = 0;
    }
  }
  return { stroke: strokes ? strokeLength / strokes : 0, inked };
}
