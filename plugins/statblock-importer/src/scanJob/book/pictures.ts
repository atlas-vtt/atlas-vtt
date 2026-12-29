import type { Rect } from '../../geometry/rect';
import type { PageBitmap, PictureSpec } from '../../worker/protocol';
import type { NoteVault } from '../noteWriter';
import type { Crop } from './bookDraft';

/**
 * The squares of a page saved as pictures: drawn at the scan's own resolution, never smaller than a
 * token needs and never larger than a token can use, and encoded as PNG by the browser.
 */

/** Pixels per point of a page scanned at 300 dpi. */
const SCAN_SCALE = 300 / 72;
export const PICTURE_MIN_SIDE = 512;
export const PICTURE_MAX_SIDE = 2048;
/**
 * Pixel side for Atlas library tokens: Atlas frames a token onto a 400 px canvas at `TOKEN_CROP_FRACTION = 0.8`,
 * so `400 / 0.8 = 500` gives 1:1 pixel alignment at Atlas's maximum token resolution without oversampling.
 */
export const TOKEN_PICTURE_SIDE = 500;

/** The picture formats Atlas's library takes as they are, by file extension. */
const LIBRARY_FORMATS: ReadonlySet<string> = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

/** The render scale (pixels per point) for a square `side` points wide. */
export function pictureScale(side: number): number {
  const wanted = Math.min(PICTURE_MAX_SIDE, Math.max(PICTURE_MIN_SIDE, side * SCAN_SCALE));
  return wanted / Math.max(1, side);
}

/** What `draw` draws as a PNG `width` × `height` pixels. */
export async function pictureBlobOf(width: number, height: number, draw: (context: OffscreenCanvasRenderingContext2D) => void): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No drawing surface for the picture.');
  draw(context);
  return canvas.convertToBlob({ type: 'image/png' });
}

/** `bitmap` as a PNG `width` × `height` pixels, drawn at `x`, `y`: transparent around it. */
export function pictureBlob(bitmap: PageBitmap, { width, height, x, y } = { width: bitmap.width, height: bitmap.height, x: 0, y: 0 }): Promise<Blob> {
  return pictureBlobOf(width, height, (context) => {
    if (bitmap.bitmap) context.drawImage(bitmap.bitmap, x, y);
    else if (bitmap.rgba) context.putImageData(new ImageData(new Uint8ClampedArray(bitmap.rgba), bitmap.width, bitmap.height), x, y);
  });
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

/** Worker render and PNG frame specification for `crop`, at `fixedSide` pixels when given else at `pictureScale`. */
export function pictureSpec(crop: Crop, page: { readonly width: number; readonly height: number }, fixedSide?: number): PictureSpec {
  const side = crop.rect[2] - crop.rect[0];
  const scale = fixedSide !== undefined ? fixedSide / Math.max(1, side) : pictureScale(side);
  const part = pagePart(crop.rect, page, scale);
  if (!part) throw new Error('The square lies beyond its page.');
  const pixels = fixedSide !== undefined ? Math.max(1, Math.round(fixedSide)) : Math.max(1, Math.ceil(side * scale));
  if (part.region.every((value, index) => value === crop.rect[index])) {
    const width = fixedSide !== undefined ? pixels : Math.max(1, Math.ceil((part.region[2] - part.region[0]) * scale));
    const height = fixedSide !== undefined ? pixels : Math.max(1, Math.ceil((part.region[3] - part.region[1]) * scale));
    return { rect: part.region, scale, width, height, x: 0, y: 0 };
  }
  return { rect: part.region, scale, width: pixels, height: pixels, x: part.x, y: part.y };
}

/** The square `crop` of its page as a PNG at the scan's resolution (or `fixedSide` pixels); what of it lies beyond the page is transparent. */
export async function renderPicture(draw: DrawRegion, crop: Crop, page: { readonly width: number; readonly height: number }, fixedSide?: number): Promise<ArrayBuffer> {
  const spec = pictureSpec(crop, page, fixedSide);
  const bitmap = await draw(crop.page, spec.rect, spec.scale);
  try {
    const frame = spec.x === 0 && spec.y === 0 && bitmap.width === spec.width && bitmap.height === spec.height
      ? { width: bitmap.width, height: bitmap.height, x: 0, y: 0 }
      : { width: spec.width, height: spec.height, x: spec.x, y: spec.y };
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

/** A picture of the vault, by its path, as Atlas's library takes it. */
export async function vaultPicture(vault: Pick<NoteVault, 'readBinary'>, path: string): Promise<ArrayBuffer> {
  const bytes = await vault.readBinary(path);
  if (!bytes) throw new Error(`The vault has no picture at ${path}.`);
  return libraryPicture(bytes, path.slice(path.lastIndexOf('.') + 1));
}
