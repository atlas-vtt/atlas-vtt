import type { Rect } from '../../geometry/rect';
import type { PageBitmap } from '../../worker/protocol';
import type { Crop } from './bookDraft';

/**
 * The squares of a page saved as pictures: drawn at the scan's own resolution, never smaller than a
 * token needs and never larger than a token can use, and encoded as PNG by the browser.
 */

/** Pixels per point of a page scanned at 300 dpi. */
const SCAN_SCALE = 300 / 72;
export const PICTURE_MIN_SIDE = 512;
export const PICTURE_MAX_SIDE = 2048;

/** The picture formats Atlas's library takes as they are, by file extension. */
const LIBRARY_FORMATS: ReadonlySet<string> = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

/** The render scale (pixels per point) for a square `side` points wide. */
export function pictureScale(side: number): number {
  const wanted = Math.min(PICTURE_MAX_SIDE, Math.max(PICTURE_MIN_SIDE, side * SCAN_SCALE));
  return wanted / Math.max(1, side);
}

/** `bitmap` as a PNG `width` × `height` pixels, drawn at `x`, `y`: transparent around it. */
export async function pictureBlob(bitmap: PageBitmap, { width, height, x, y } = { width: bitmap.width, height: bitmap.height, x: 0, y: 0 }): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No drawing surface for the picture.');
  if (bitmap.bitmap) context.drawImage(bitmap.bitmap, x, y);
  else if (bitmap.rgba) context.putImageData(new ImageData(new Uint8ClampedArray(bitmap.rgba), bitmap.width, bitmap.height), x, y);
  return canvas.convertToBlob({ type: 'image/png' });
}

export async function pngOf(bitmap: PageBitmap): Promise<ArrayBuffer> {
  return (await pictureBlob(bitmap)).arrayBuffer();
}

/** Draws a page (`rect` null), or a region of it, at `scale` pixels per point. */
export type DrawRegion = (page: number, rect: Rect | null, scale: number) => Promise<PageBitmap>;

/** A page, or a region of it, drawn by `draw` at `scale` pixels per point, as a PNG. */
export async function renderPng(draw: DrawRegion, page: number, rect: Rect | null, scale: number): Promise<ArrayBuffer> {
  const bitmap = await draw(page, rect, scale);
  try {
    return await pngOf(bitmap);
  } finally {
    bitmap.bitmap?.close();
  }
}

/** The part of a picture's square that lies on its page, and where that part lies in the picture's pixels. */
export interface PagePart {
  readonly region: Rect;
  readonly x: number;
  readonly y: number;
}

/** The part of `rect` on the page; `null` where it lies wholly beyond it. */
export function pagePart(rect: Rect, page: { readonly width: number; readonly height: number }, scale: number): PagePart | null {
  const region: Rect = [Math.max(0, rect[0]), Math.max(0, rect[1]), Math.min(page.width, rect[2]), Math.min(page.height, rect[3])];
  if (region[2] <= region[0] || region[3] <= region[1]) return null;
  return { region, x: Math.round((region[0] - rect[0]) * scale), y: Math.round((region[1] - rect[1]) * scale) };
}

/** The square `crop` of its page as a PNG at the scan's resolution; what of it lies beyond the page is transparent. */
export async function renderPicture(draw: DrawRegion, crop: Crop, page: { readonly width: number; readonly height: number }): Promise<ArrayBuffer> {
  const side = crop.rect[2] - crop.rect[0];
  const scale = pictureScale(side);
  const part = pagePart(crop.rect, page, scale);
  if (!part) throw new Error('The square lies beyond its page.');
  if (part.region.every((value, index) => value === crop.rect[index])) return renderPng(draw, crop.page, crop.rect, scale);
  const pixels = Math.max(1, Math.ceil(side * scale));
  const frame = { width: pixels, height: pixels, x: part.x, y: part.y };
  const bitmap = await draw(crop.page, part.region, scale);
  try {
    return await (await pictureBlob(bitmap, frame)).arrayBuffer();
  } finally {
    bitmap.bitmap?.close();
  }
}

/** A vault picture's bytes as Atlas's library takes them: as they are, or drawn again as PNG. */
export async function libraryPicture(bytes: ArrayBuffer, extension: string): Promise<ArrayBuffer> {
  if (LIBRARY_FORMATS.has(extension.toLowerCase())) return bytes;
  const image = await createImageBitmap(new Blob([bytes]));
  try {
    return await pngOf({ width: image.width, height: image.height, bitmap: image, rgba: null });
  } finally {
    image.close();
  }
}
