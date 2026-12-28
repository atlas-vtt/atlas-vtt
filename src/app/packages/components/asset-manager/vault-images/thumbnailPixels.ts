/** Sharp in a card of the grid (~100–180px wide) at 1×, scaled up with display density to 384px at 2×. */
const BASE_THUMBNAIL_SIZE = 192;
const MAX_THUMBNAIL_SIZE = 384;

/** The longer side of a thumbnail on this screen, in pixels: another once the window is zoomed or moved to another screen. */
export function thumbnailPixels(): number {
  const dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1;
  return Math.min(MAX_THUMBNAIL_SIZE, Math.max(BASE_THUMBNAIL_SIZE, Math.ceil(BASE_THUMBNAIL_SIZE * dpr)));
}
