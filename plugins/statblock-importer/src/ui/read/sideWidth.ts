/**
 * The width of the reader's left side panel, in CSS pixels. Kept in the importer's settings and applied through
 * `SIDE_WIDTH_PROPERTY` on the book's shell (or the reader itself outside one) so docked columns, top bars, compact
 * sheets and Zen mode stay aligned.
 */
export const SIDE_WIDTH = {
  default: 264,
  /** Keeps the three tabs (Contents, Bookmarks, Highlights) readable on one line. */
  min: 240,
  /** Absolute upper cap even on wide displays. */
  max: 520,
  /** Minimum width kept for the reading pages beside a docked sidebar. */
  pagesRoom: 240,
  /** Breathing room kept beside an overlay sidebar in compact or Zen mode. */
  overlayMargin: 32,
  /** Width of the docked right-hand tool panel (`$side-width` in `_reader.scss`). */
  endWidth: 264,
  /** Step in CSS pixels for keyboard resizing with ArrowLeft / ArrowRight. */
  step: 16,
} as const;

/** The CSS custom property that sets the reader's left side panel width. */
export const SIDE_WIDTH_PROPERTY = '--asi-side-width';

/** Maximum sidebar width that fits inside a reader `readerWidth` pixels wide. Pure. */
export function maxSideWidth(readerWidth: number, overlay: boolean, endDocked = false): number {
  if (!Number.isFinite(readerWidth) || readerWidth <= 0) return SIDE_WIDTH.max;
  const reserve = overlay ? SIDE_WIDTH.overlayMargin : SIDE_WIDTH.pagesRoom + (endDocked ? SIDE_WIDTH.endWidth : 0);
  return Math.round(Math.min(SIDE_WIDTH.max, Math.max(SIDE_WIDTH.min, readerWidth - reserve)));
}

/** `width` clamped to the sidebar's bounds for `readerWidth`, `overlay` (compact/Zen) and `endDocked`. Pure. */
export function clampSideWidth(width: number, readerWidth: number, overlay: boolean, endDocked = false): number {
  const upper = maxSideWidth(readerWidth, overlay, endDocked);
  return Math.round(Math.max(SIDE_WIDTH.min, Math.min(width, upper)));
}

/** The ancestor that owns `SIDE_WIDTH_PROPERTY`: the book shell where docked headers inherit it, else the reader. */
export function sideWidthHost(reader: HTMLElement): HTMLElement {
  return reader.closest<HTMLElement>('.asi-book-shell') ?? reader;
}
