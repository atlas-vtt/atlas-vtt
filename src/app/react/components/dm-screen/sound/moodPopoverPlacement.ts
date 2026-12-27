import { fitList } from '../../../../packages/components/primitives/popoverFit';

/** Room a popover keeps from its tile and from the window's edges, in px. */
export const POPOVER_GAP = 10;
export const POPOVER_MARGIN = 8;
/** How far from the popover's corners its caret may sit, so it never meets their curve. */
const CARET_INSET = 28;

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PopoverPlace {
  left: number;
  top: number;
  /** Below the tile, or above it where the room below runs out and above holds more. */
  side: 'below' | 'above';
  /** The caret's distance from the popover's left edge: under the tile's middle where it can be. */
  caret: number;
  /** For a popover that scrolls within: its height where it is taller than the room on its side, else null. */
  maxHeight: number | null;
}

/**
 * Where a popover of `size` stands for the tile `anchor` in a window of `view`: under it, centred on
 * it, kept inside the window; above it only where it fits there and not below. One that `scrolls`
 * is cut to the room on its side, so it never covers its tile; any other slides back into the window.
 * One that starts with its tile (`fromStart`) has its left edge at the tile's instead.
 */
export function placeUnderTile(anchor: Box, size: { width: number; height: number }, view: { width: number; height: number }, scrolls = false, fromStart = false): PopoverPlace {
  const fit = fitList({ top: anchor.top, bottom: anchor.top + anchor.height }, size.height, { left: 0, top: 0, right: view.width, bottom: view.height }, POPOVER_GAP, POPOVER_MARGIN);
  const side = fit.up ? 'above' : 'below';
  const maxHeight = scrolls ? fit.maxHeight : null;
  const height = maxHeight ?? size.height;
  const rawTop = side === 'below' ? anchor.top + anchor.height + POPOVER_GAP : anchor.top - POPOVER_GAP - height;
  const top = Math.max(POPOVER_MARGIN, Math.min(rawTop, view.height - POPOVER_MARGIN - height));
  const centre = anchor.left + anchor.width / 2;
  const left = Math.max(POPOVER_MARGIN, Math.min(fromStart ? anchor.left : centre - size.width / 2, view.width - POPOVER_MARGIN - size.width));
  const caret = Math.max(CARET_INSET, Math.min(centre - left, size.width - CARET_INSET));
  return { left, top, side, caret, maxHeight };
}
