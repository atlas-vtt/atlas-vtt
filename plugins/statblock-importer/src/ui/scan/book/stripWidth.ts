/**
 * The width of the strip beside a book's spread, in CSS pixels. The stylesheet clamps it with the
 * same limits as the tab is resized (`_scan-book.scss`), so the width chosen comes back once the
 * tab is wide enough again.
 */
export const STRIP_WIDTH = {
  default: 400,
  /** Atlas's sheet stays usable down to it. */
  min: 320,
  /** The share of the book view the strip may take at most, so the spread keeps room. */
  maxShare: 0.4,
} as const;

/** The CSS custom property on the book's grid that holds the strip's width. */
export const STRIP_WIDTH_PROPERTY = '--asi-strip-width';

/** `width` within the strip's limits in a book view `room` pixels wide; the least width wins over the share. Pure. */
export function clampStripWidth(width: number, room: number): number {
  return Math.round(Math.max(STRIP_WIDTH.min, Math.min(width, room * STRIP_WIDTH.maxShare)));
}
