import type { AtlasPlayerView } from '../../atlas/atlasPlayerView';
import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import type { PageSize } from '../read/placed';
import { captureScale, captureSlices, encodeBitmap, WEBP_QUALITY, type CaptureSpec } from './captureImage';

/**
 * A piece of a page as the players see it: drawn from the PDF, so sharp at any zoom and without what the reader lays
 * over the page, encoded as WebP (PNG where the browser cannot write WebP), and handed to Atlas's player view.
 */

/** The picture's longer side at most, in pixels: larger is only slower to send to an online table. */
export const LONG_SIDE = 2400;
export { WEBP_QUALITY };

const HANDOUT_SPEC: CaptureSpec = { sharpness: 3, longSide: LONG_SIDE, quality: WEBP_QUALITY };

/** The render scale of an area of a page, in pixels per point: three times 100%, its long side 2,400 pixels at most, never past a page's own render. */
export function handoutScale(rect: Rect, page: PageSize): number {
  return captureScale(rect[2] - rect[0], rect[3] - rect[1], [page], HANDOUT_SPEC);
}

/** What the players' handout is called: the book and the page's number as the reader shows it. */
export function handoutName(book: string, page: number): string {
  return t('reader.show.name', { book, page: page + 1 });
}

/** `bitmap` as WebP bytes, or PNG where the browser writes no WebP (`convertToBlob` falls back to PNG). */
export const encodeHandout = encodeBitmap;

/** An area of a page of the book; for a picture, its own images (`PagePicture.draws`), shown without what lies over them. */
export interface PageArea {
  readonly page: number;
  readonly rect: Rect;
  readonly draws?: readonly number[];
}

/** Draws `area` from the PDF in its worker, encodes it and shows it to the players under `name`: whether they are shown it. */
export async function showArea(document: Pick<PdfDocument, 'regionImage' | 'pageSize'>, playerView: AtlasPlayerView, area: PageArea, name: string): Promise<boolean> {
  const pageSize = document.pageSize(area.page);
  const bytes = await captureSlices(
    document,
    [{ page: area.page, pageSize, rect: area.rect, ...(area.draws && { draws: area.draws }) }],
    area.rect[2] - area.rect[0],
    area.rect[3] - area.rect[1],
    HANDOUT_SPEC,
  );
  return playerView.showImage(bytes, name);
}
