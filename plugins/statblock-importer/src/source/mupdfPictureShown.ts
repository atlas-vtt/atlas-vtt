import type { PDFPage, Page } from 'mupdf';
import type { Rect } from '../geometry/rect';
import type { Mupdf } from './mupdfLoader';
import { renderPictureAlone } from './mupdfPictureAlone';
import { renderRegion } from './mupdfRender';
import type { RenderedImage } from './pdfTypes';
import { pictureOnBackdrop } from './pictureBackdrop';

/** The longer side, in pixels, of the page render the paper's colour is read from: enough to outvote text and rules. */
const PAPER_SIDE = 256;

/** A picture drawn alone, on the paper the book drew it on where it needs a backdrop (`pictureOnBackdrop`). */
export function renderPictureShown(mupdf: Mupdf, page: Page | PDFPage, rect: Rect, scale: number, draws: readonly number[]): RenderedImage | null {
  const alone = renderPictureAlone(mupdf, page, rect, scale, draws);
  if (!alone) return null;
  const paperScale = Math.min(scale, PAPER_SIDE / Math.max(1, rect[2] - rect[0], rect[3] - rect[1]));
  return pictureOnBackdrop(alone, () => renderRegion(mupdf, page, rect, paperScale));
}
