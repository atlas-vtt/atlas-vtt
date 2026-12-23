import type { ArtSurface, ImageLayout } from './imageJob';
import { releaseCanvas } from './canvasLimit';
import { drawBackdrop } from './frameBackdrop';
import { frameArt } from './frameArt';
import { fitWithin, frameImageRect, frameSize, type Size } from './imageLayout';

/**
 * Runs inside an image worker: the vellum behind a token's art as a picture of its own, and what art shows through to
 * it. Nothing here may touch the DOM or Obsidian.
 */

type Drawable = ImageBitmap | OffscreenCanvas;
type VellumLayout = Extract<ImageLayout, { kind: 'vellum' }>;

/** Scales `art` to `size` (`reduce` halves it first where that is far); the caller frees what it gets back. */
export type Reduce = (art: Drawable, size: Size) => Promise<Drawable>;

/** The width and height of a frame `aspect` times as high as wide whose longer side is `side`. */
export function vellumSize(side: number, aspect: number): Size {
  return aspect >= 1
    ? { width: Math.max(1, Math.round(side / aspect)), height: side }
    : { width: side, height: Math.max(1, Math.round(side * aspect)) };
}

/**
 * The vellum of `layout` behind `bitmap`: painted on the square around the frame's middle, where the art lies at the
 * layout's placement and casts its shadows, then cut to the frame's own proportions. The art itself is left out.
 */
export async function renderVellum(bitmap: ImageBitmap, layout: VellumLayout, reduce: Reduce): Promise<OffscreenCanvas> {
  const framed = frameArt(bitmap, { kind: 'frame', placement: layout.placement, minSize: layout.minSize, maxSize: layout.maxSize, keyPaper: layout.keyPaper });
  const side = frameSize(bitmap, layout.placement, layout.minSize, layout.maxSize);
  const rect = frameImageRect(bitmap, layout.placement, side);
  const square = new OffscreenCanvas(side, side);
  const ctx = square.getContext('2d');
  if (!ctx) throw new Error('Could not create a drawing surface for the image.');
  const scaled = await reduce(framed.art, rect);
  await drawBackdrop(ctx, side, layout.vellum, scaled, rect);
  if (scaled !== framed.art) free(scaled);
  if (framed.art !== bitmap) free(framed.art);
  const { width, height } = vellumSize(side, layout.aspect);
  if (width === side && height === side) return square;
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')?.drawImage(square, (side - width) / 2, (side - height) / 2, width, height, 0, 0, width, height);
  return canvas;
}

function free(drawable: Drawable): void {
  if (drawable instanceof ImageBitmap) drawable.close();
  else releaseCanvas(drawable);
}

/** What `bitmap` shows through, and for art on paper a copy of it cut out, at most `maxSize` a side; null for any other. */
export async function readSurface(bitmap: ImageBitmap, maxSize: number, reduce: Reduce): Promise<{ surface: ArtSurface; cutOut: OffscreenCanvas | null }> {
  const whole = { centerX: 0.5, centerY: 0.5, width: 1, fit: 'contain' as const };
  const framed = frameArt(bitmap, { kind: 'frame', placement: whole, minSize: 1, maxSize, keyPaper: true });
  if (framed.paper === null) {
    if (framed.art !== bitmap) free(framed.art);
    return { surface: framed.subject ? 'see-through' : 'opaque', cutOut: null };
  }
  const size = fitWithin(bitmap, maxSize, maxSize);
  const scaled = await reduce(framed.art, size);
  const cutOut = new OffscreenCanvas(size.width, size.height);
  cutOut.getContext('2d')?.drawImage(scaled, 0, 0, size.width, size.height);
  if (scaled !== framed.art) free(scaled);
  free(framed.art);
  return { surface: 'paper', cutOut };
}
