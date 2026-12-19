import type { GrayImage, Rect } from '../scanTypes';

/** The bands of a statblock's box that each read top to bottom. */
export interface BoxColumns {
  /** The band across the top of a two-column box (name, type line, armour class); null without one. */
  readonly header: Rect | null;
  readonly columns: readonly Rect[];
}

/** The box's own border is kept out of every band. */
const BORDER = 3;
/** A box narrower than this share of the page's width has one column. */
const WIDE_FROM = 0.55;
/** Ink is at least this much darker than the box's fill. */
const INK_BELOW_FILL = 70;
/** The gutter is sought this share of the box's width to either side of its middle. */
const GUTTER_REACH = 0.12;
/** A gutter that begins lower than this share of the box's height is none: the box is one column. */
const MAX_HEADER_SHARE = 0.35;
const MIN_HEADER_HEIGHT = 12;
/**
 * A box over dark art has no border of its own there, and its lower edge is found a few pixels
 * down in the art: the gutter is sought from the lowest row of fill, which lies no further above
 * the box's lower edge than this share of the page's width.
 */
const BOTTOM_EDGE = 0.01;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? NaN;
}

/**
 * Splits a wide box into a header band and two columns by its ink-free gutter; a narrow box is one
 * column. The gutter is the strip near the box's middle that stays free of ink furthest up from the
 * bottom of the box's fill; what lies above its upper end spans both columns.
 *
 * @param pageWidth the width the page was rendered at, in pixels
 */
export function columnsOf(image: GrayImage, box: Rect, pageWidth: number): BoxColumns {
  const { width, data } = image;
  const at = (x: number, y: number): number => data[y * width + x] ?? NaN;
  const boxWidth = box.x1 - box.x0;
  const boxHeight = box.y1 - box.y0;
  const inner: Rect = { x0: box.x0 + BORDER, x1: box.x1 - BORDER, y0: box.y0 + BORDER, y1: box.y1 - BORDER };
  if (boxWidth < pageWidth * WIDE_FROM) return { header: null, columns: [inner] };
  // the fill's level from a sparse sample
  const sample: number[] = [];
  for (let y = inner.y0; y < inner.y1; y += 7) {
    for (let x = inner.x0; x < inner.x1; x += 11) sample.push(at(x, y));
  }
  const ink = median(sample) - INK_BELOW_FILL;
  const middle = (inner.x0 + inner.x1) >> 1;
  const span = Math.round(boxWidth * GUTTER_REACH);
  // per x: the highest row from which the pixel column is free of ink down to the bottom, where the bottom is the lowest row of fill
  const edge = Math.round(pageWidth * BOTTOM_EDGE);
  let best: { top: number; bottom: number; x0: number; x1: number } | null = null;
  for (let x = middle - span; x <= middle + span; x++) {
    let y = inner.y1 - 1;
    // the fill begins where three rows are free of ink: a single brighter row between the art and the box's own line is not it
    while (y > inner.y1 - edge && !(at(x, y) > ink && at(x, y - 1) > ink && at(x, y - 2) > ink)) y--;
    const bottom = y;
    while (y > inner.y0 && at(x, y) > ink) y--;
    if (!best || y < best.top) best = { top: y, bottom, x0: x, x1: x };
    else if (y <= best.top + 4 && x === best.x1 + 1) best.x1 = x;
  }
  if (!best || best.top - inner.y0 > boxHeight * MAX_HEADER_SHARE) return { header: null, columns: [inner] };
  // the columns end where the fill ends: what lies below is the box's edge and the art under it
  const floor = best.bottom + 1;
  // the gutter is as wide as the columns stay free below its upper end
  const from = best.top + 6;
  const isFree = (x: number): boolean => {
    for (let y = from; y < floor; y += 2) {
      if (at(x, y) <= ink) return false;
    }
    return true;
  };
  let gutterLeft = best.x0;
  let gutterRight = best.x1;
  while (gutterLeft > inner.x0 && isFree(gutterLeft - 1)) gutterLeft--;
  while (gutterRight < inner.x1 && isFree(gutterRight + 1)) gutterRight++;
  const gutter = (gutterLeft + gutterRight) >> 1;
  const top = best.top + 3;
  return {
    header: top - inner.y0 > MIN_HEADER_HEIGHT ? { x0: inner.x0, x1: inner.x1, y0: inner.y0, y1: top } : null,
    columns: [{ x0: inner.x0, x1: gutter, y0: top, y1: floor }, { x0: gutter, x1: inner.x1, y0: top, y1: floor }],
  };
}
