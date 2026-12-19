import type { PdfDocument } from '../book/pdfDocument';
import type { Crop } from '../scanJob/book/bookDraft';
import { scaleStep } from '../worker/bitmapCache';
import type { DrawPicture } from './TokenPictures';

/**
 * A token's square drawn from the book's pages and made its own picture `side` pixels across: the render comes from the
 * pages' worker and its cache, and the copy is the token's, which that cache closing a render cannot touch.
 */
export function drawTokenPicture(document: Pick<PdfDocument, 'pageImage'>): DrawPicture<ImageBitmap> {
  return async (crop: Crop, side: number, signal: AbortSignal): Promise<ImageBitmap> => {
    const [x0, y0, x1, y1] = crop.rect;
    const wide = Math.max(1, x1 - x0);
    const render = await document.pageImage(crop.page, crop.rect, scaleStep(side / wide), signal);
    const source = render.bitmap ?? (render.rgba ? new ImageData(new Uint8ClampedArray(render.rgba), render.width, render.height) : null);
    // A render the cache closed meanwhile reads as 0 wide.
    if (!source || source.width === 0) throw new Error(`Page ${crop.page + 1} gave no picture for a token.`);
    return createImageBitmap(source, { resizeWidth: side, resizeHeight: Math.max(1, Math.round((side * Math.max(1, y1 - y0)) / wide)), resizeQuality: 'high' });
  };
}
