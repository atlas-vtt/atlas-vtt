import type { PdfDocument } from '../book/pdfDocument';
import type { Crop } from '../scanJob/book/bookDraft';
import { scaleStep } from '../worker/bitmapCache';
import type { DrawPicture } from './TokenPictures';

type TokenPictureDocument = Pick<PdfDocument, 'pageImage'> & Partial<Pick<PdfDocument, 'cachedAnyPageImage' | 'pageSize'>>;

async function cropFromCachedPage(
  document: TokenPictureDocument,
  crop: Crop,
  side: number,
  targetHeight: number,
  signal: AbortSignal,
): Promise<ImageBitmap | null> {
  if (signal.aborted || typeof createImageBitmap !== 'function') return null;
  const cached = document.cachedAnyPageImage?.(crop.page);
  const bitmap = cached?.bitmap;
  if (!bitmap || bitmap.width === 0 || cached.width === 0 || cached.height === 0) return null;
  const page = document.pageSize?.(crop.page);
  if (!page || page.width <= 0 || page.height <= 0) return null;
  const [x0, y0, x1, y1] = crop.rect;
  const scaleX = cached.width / page.width;
  const scaleY = cached.height / page.height;
  const sx = x0 * scaleX;
  const sy = y0 * scaleY;
  const sw = (x1 - x0) * scaleX;
  const sh = (y1 - y0) * scaleY;
  // Only crop from the cached page when the crop lies inside it at full target sharpness.
  if (sx < 0 || sy < 0 || sx + sw > cached.width || sy + sh > cached.height || sw < side || sh < targetHeight) return null;
  const rx = Math.floor(sx);
  const ry = Math.floor(sy);
  const rw = Math.min(cached.width - rx, Math.max(1, Math.round(sw)));
  const rh = Math.min(cached.height - ry, Math.max(1, Math.round(sh)));
  try {
    const cropped = await createImageBitmap(bitmap, rx, ry, rw, rh, { resizeWidth: side, resizeHeight: targetHeight, resizeQuality: 'high' });
    if (signal.aborted) {
      cropped.close();
      return null;
    }
    return cropped;
  } catch {
    return null;
  }
}

/**
 * A token's square drawn from the book's pages and made its own picture `side` pixels across: when the page is
 * already cached at full sharpness, the thumbnail crops directly from that bitmap without a PDF worker round-trip;
 * otherwise the render comes from the pages' worker and its cache. The returned copy is the token's own, which that
 * cache closing a render cannot touch.
 */
export function drawTokenPicture(document: TokenPictureDocument): DrawPicture<ImageBitmap> {
  return async (crop: Crop, side: number, signal: AbortSignal): Promise<ImageBitmap> => {
    const [x0, y0, x1, y1] = crop.rect;
    const wide = Math.max(1, x1 - x0);
    const targetHeight = Math.max(1, Math.round((side * Math.max(1, y1 - y0)) / wide));
    const fast = await cropFromCachedPage(document, crop, side, targetHeight, signal);
    if (fast) return fast;
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const render = await document.pageImage(crop.page, crop.rect, scaleStep(side / wide), signal);
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const source = render.bitmap ?? (render.rgba ? new ImageData(new Uint8ClampedArray(render.rgba), render.width, render.height) : null);
    // A render the cache closed meanwhile reads as 0 wide.
    if (!source || source.width === 0) throw new Error(`Page ${crop.page + 1} gave no picture for a token.`);
    return createImageBitmap(source, { resizeWidth: side, resizeHeight: targetHeight, resizeQuality: 'high' });
  };
}
