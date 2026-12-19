import { scaleStep, scaleStepBelow } from '../../worker/bitmapCache';

/**
 * The spread's zoom, as a factor of the size that fits it into its room, and the arithmetic that
 * keeps the point under the pointer still while it zooms. Pure.
 */

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;
/** What one press of zoom in or zoom out multiplies the zoom by. */
export const ZOOM_STEP = 1.25;
/** Wheel pixels that double the zoom: a trackpad pinch sends many small ones, a mouse wheel a few large. */
const WHEEL_DOUBLING = 200;
/** Most zoom (in doublings) one wheel event may add, so an accelerated flick of the wheel stays controllable. */
const MAX_EVENT_DOUBLINGS = 1;
/** Time constant of the zoom's glide, as Atlas's map zooms: 95 % of the way is covered after three of these. */
const ZOOM_TIME_CONSTANT_MS = 55;
/** Zoom left to go (in doublings) below which the glide is there (under a pixel on desktop pages). */
const SETTLE_DOUBLINGS = 1.5e-3;
/** A page is rendered with no more pixels than this, so two pages zoomed far stay within the render cache. */
export const MAX_PAGE_PIXELS = 12_000_000;
/** Pixels a wheel's line stands for. */
const LINE_PIXELS = 16;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** A wheel's delta in pixels, whatever unit it came in; `page` is the pixels of one page of scrolling. */
export function wheelPixels(delta: number, mode: number, page: number): number {
  if (mode === 1) return delta * LINE_PIXELS;
  if (mode === 2) return delta * page;
  return delta;
}

/** Doublings (log2 of the factor) a wheel moving `pixels` with the zoom key held asks for; a turn towards the user zooms out. */
export function wheelDoublings(pixels: number): number {
  return Math.max(-MAX_EVENT_DOUBLINGS, Math.min(MAX_EVENT_DOUBLINGS, -pixels / WHEEL_DOUBLING));
}

/**
 * `zoom` moved toward `target` for `elapsedMs`. The approach is exponential in log space, so it is
 * as fast at every zoom and does not depend on the frame rate.
 */
export function approachZoom(zoom: number, target: number, elapsedMs: number): number {
  const remaining = Math.log2(target / zoom) * Math.exp(-elapsedMs / ZOOM_TIME_CONSTANT_MS);
  return Math.abs(remaining) < SETTLE_DOUBLINGS ? target : target / 2 ** remaining;
}

/**
 * Where content `length` long starts in a view `view` long (0 at the view's start, negative once
 * scrolled), as the view can show it: centred while it is shorter, never past either end.
 */
export function clampStart(start: number, view: number, length: number): number {
  return length <= view ? (view - length) / 2 : Math.min(0, Math.max(view - length, start));
}

/**
 * Where content `base` long at zoom 1 starts after it went from zoom `from` to `to` around the point
 * `anchor` of the view: the content under the anchor stays there, as far as the view allows.
 */
export function zoomedStart(start: number, from: number, to: number, anchor: number, view: number, base: number): number {
  return clampStart(anchor - ((anchor - start) * to) / from, view, base * to);
}

/**
 * Where content starts at zoom `next` on its glide from `start` at `zoom` to `goal` at `goalZoom`:
 * on the line between them in zoom and start. When `goal` is where the zoom keeps the point under the
 * pointer, every point of that line keeps it too, even where the content, narrower than its view, is
 * laid out centred; a goal the view held back (centred, or at an end) is reached as smoothly.
 */
export function glidedStart(start: number, zoom: number, next: number, goal: number, goalZoom: number): number {
  return next === goalZoom || zoom === goalZoom ? goal : start + ((goal - start) * (next - zoom)) / (goalZoom - zoom);
}

/**
 * Where content now `length` long starts in a view `view` long so that what stood at the middle of
 * the view `was` long, while the content started at `start` and was `wasLength` long, stands there again.
 */
export function middleStart(start: number, was: number, wasLength: number, view: number, length: number): number {
  const share = wasLength > 0 ? (was / 2 - start) / wasLength : 0.5;
  return clampStart(view / 2 - share * length, view, length);
}

/** The most pixels per point a page of this size is rendered at: no more pixels than a page may have. */
export function maxPageScale(page: { readonly width: number; readonly height: number }): number {
  const area = page.width * page.height;
  return area > 0 ? scaleStepBelow(Math.sqrt(MAX_PAGE_PIXELS / area)) : 0;
}

/** The render scale of pages `cssScale` CSS pixels per point on a screen of `pixelRatio`: no more pixels than a page may have. */
export function pageRenderScale(cssScale: number, pixelRatio: number, page: { readonly width: number; readonly height: number }): number {
  if (cssScale <= 0 || page.width * page.height <= 0) return 0;
  return Math.min(scaleStep(cssScale * pixelRatio), maxPageScale(page));
}
