import type { ArtSurface, ImageLayout, SurfaceMasks } from './imageJob';
import { releaseCanvas } from './canvasLimit';
import { drawBackdrop } from './frameBackdrop';
import { frameArt } from './frameArt';
import { fitWithin, frameImageRect, frameSize, type Size } from './imageLayout';
import { alphaMaskOf, clearInOpening, maskSize, type AlphaMask } from './openingClear';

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

/** The alpha of `art` at its mask's size (`openingClear.ts`). */
function maskOf(art: Drawable): AlphaMask {
  const size = maskSize(art);
  const canvas = new OffscreenCanvas(size.width, size.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not create a drawing surface for the image.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(art, 0, 0, size.width, size.height);
  const mask = alphaMaskOf(ctx.getImageData(0, 0, size.width, size.height).data, size.width, size.height);
  releaseCanvas(canvas);
  return mask;
}

/** A painted vellum, and the share of its inner disc the art leaves clear (`clearInOpening`). */
export interface RenderedVellum {
  canvas: OffscreenCanvas;
  clear: number;
}

/**
 * The vellum of `layout` behind `bitmap`: painted on the square around the frame's middle, where the art lies at the
 * layout's placement and casts its shadows, then cut to the frame's own proportions. The art itself is left out.
 */
export async function renderVellum(bitmap: ImageBitmap, layout: VellumLayout, reduce: Reduce): Promise<RenderedVellum> {
  const framed = frameArt(bitmap, { kind: 'frame', placement: layout.placement, minSize: layout.minSize, maxSize: layout.maxSize, keyPaper: layout.keyPaper });
  const side = frameSize(bitmap, layout.placement, layout.minSize, layout.maxSize);
  const rect = frameImageRect(bitmap, layout.placement, side);
  const square = new OffscreenCanvas(side, side);
  const ctx = square.getContext('2d');
  if (!ctx) throw new Error('Could not create a drawing surface for the image.');
  const scaled = await reduce(framed.art, rect);
  await drawBackdrop(ctx, side, layout.vellum, scaled, rect);
  const size = vellumSize(side, layout.aspect);
  const clear = clearInOpening(maskOf(framed.art), bitmap, layout.placement, layout.aspect);
  if (scaled !== framed.art) free(scaled);
  if (framed.art !== bitmap) free(framed.art);
  if (size.width === side && size.height === side) return { canvas: square, clear };
  const canvas = new OffscreenCanvas(size.width, size.height);
  canvas.getContext('2d')?.drawImage(square, (side - size.width) / 2, (side - size.height) / 2, size.width, size.height, 0, 0, size.width, size.height);
  return { canvas, clear };
}

function free(drawable: Drawable): void {
  if (drawable instanceof ImageBitmap) drawable.close();
  else releaseCanvas(drawable);
}

/**
 * What `bitmap` shows through, and a copy of it at most `maxSize` a side for what vellum is painted from: for art on
 * paper cut out of it, else as it is.
 */
export async function readSurface(bitmap: ImageBitmap, maxSize: number, reduce: Reduce): Promise<{ surface: ArtSurface; copy: OffscreenCanvas; masks: SurfaceMasks }> {
  const whole = { centerX: 0.5, centerY: 0.5, width: 1, fit: 'contain' as const };
  // Read at twice the copy's size at most: a key of a large upload's every pixel would hold hundreds of megabytes.
  const read = fitWithin(bitmap, maxSize * 2, maxSize * 2);
  const source = read.width < bitmap.width ? await smaller(bitmap, read, reduce) : bitmap;
  const framed = frameArt(source, { kind: 'frame', placement: whole, minSize: 1, maxSize, keyPaper: true });
  const surface: ArtSurface = framed.paper !== null ? 'paper' : framed.ownAlpha ? 'see-through' : 'opaque';
  // Stray scraps dropped from art with alpha of its own are left in the copy: only the paper's key is the art's own.
  const art = framed.paper !== null ? framed.art : source;
  const size = fitWithin(bitmap, maxSize, maxSize);
  const scaled = await reduce(art, size);
  const copy = new OffscreenCanvas(size.width, size.height);
  copy.getContext('2d')?.drawImage(scaled, 0, 0, size.width, size.height);
  if (scaled !== art) free(scaled);
  // The copy is the art as vellum lies behind it: as it is, or cut out of its paper beside the paper as it was.
  const masks: SurfaceMasks = { size: { width: bitmap.width, height: bitmap.height }, alpha: framed.paper !== null ? maskOf(source) : maskOf(copy), cut: framed.paper !== null ? maskOf(copy) : null };
  if (framed.art !== source) free(framed.art);
  if (source !== bitmap) free(source);
  return { surface, copy, masks };
}

/** `bitmap` scaled to `size` as a bitmap of its own. */
async function smaller(bitmap: ImageBitmap, size: Size, reduce: Reduce): Promise<ImageBitmap> {
  const scaled = await reduce(bitmap, size);
  const canvas = new OffscreenCanvas(size.width, size.height);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(scaled, 0, 0, size.width, size.height);
  }
  if (scaled !== bitmap) free(scaled);
  return createImageBitmap(canvas);
}
