import type { AtlasPlayerView } from '../../atlas/atlasPlayerView';
import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import type { PageSize } from '../read/placed';
import { captureScale, captureSlices, encodeBitmap, WEBP_QUALITY, type CaptureSpec } from './captureImage';
import type { ResolvedCapture } from './spreadCapture';

/**
 * A piece of a page (or a two-page spread stitched seamlessly across the spine) as the players see it: drawn from the
 * PDF, so sharp at any zoom and without what the reader lays over the page, encoded as WebP (PNG where the browser
 * cannot write WebP), and handed to Atlas's player view.
 */

/** The picture's longer side at most, in pixels: larger is only slower to send to an online table. */
export const LONG_SIDE = 2400;
export { WEBP_QUALITY };

const HANDOUT_SPEC: CaptureSpec = { sharpness: 3, longSide: LONG_SIDE, quality: WEBP_QUALITY };

/** The render scale of an area of a page, in pixels per point: three times 100%, its long side 2,400 pixels at most, never past a page's own render. */
export function handoutScale(rect: Rect, page: PageSize): number {
  return captureScale(rect[2] - rect[0], rect[3] - rect[1], [page], HANDOUT_SPEC);
}

/** What the players' handout is called: the book and its page number, or page range when spanning a two-page spread. */
export function handoutName(book: string, pages: number | readonly number[]): string {
  if (typeof pages === 'number') return t('reader.show.name', { book, page: pages + 1 });
  const first = pages[0] ?? 0;
  const last = pages[pages.length - 1] ?? first;
  if (pages.length >= 2 && first !== last) return t('reader.show.nameSpread', { book, left: first + 1, right: last + 1 });
  return t('reader.show.name', { book, page: first + 1 });
}

/** `bitmap` as WebP bytes, or PNG where the browser writes no WebP (`convertToBlob` falls back to PNG). */
export const encodeHandout = encodeBitmap;

/** An area of a page of the book; for a picture, its own images (`PagePicture.draws`), shown without what lies over them. */
export interface PageArea {
  readonly page: number;
  readonly rect: Rect;
  readonly draws?: readonly number[];
}

/** Draws and stitches a resolved single-page or spread handout capture and shows it to the players under `name`. */
export async function showCapture(
  document: Pick<PdfDocument, 'regionImage' | 'pageSize'>,
  playerView: AtlasPlayerView,
  capture: ResolvedCapture,
  name: string,
): Promise<boolean> {
  const bytes = await captureSlices(document, capture.slices, capture.totalWidth, capture.totalHeight, HANDOUT_SPEC);
  return playerView.showImage(bytes, name);
}

/** Draws `area` from the PDF in its worker, encodes it and shows it to the players under `name`: whether they are shown it. */
export async function showArea(document: Pick<PdfDocument, 'regionImage' | 'pageSize'>, playerView: AtlasPlayerView, area: PageArea, name: string): Promise<boolean> {
  const pageSize = document.pageSize(area.page);
  return showCapture(
    document,
    playerView,
    {
      slices: [{ page: area.page, pageSize, rect: area.rect, ...(area.draws && { draws: area.draws }) }],
      totalWidth: area.rect[2] - area.rect[0],
      totalHeight: area.rect[3] - area.rect[1],
      pages: [area.page],
    },
    name,
  );
}
