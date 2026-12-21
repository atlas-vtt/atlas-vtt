import type { PdfDocument } from '../../book/pdfDocument';
import { t } from '../../i18n';
import { captureSlices, WEBP_QUALITY, type CaptureSpec } from '../show/captureImage';
import { resolveCapture, type ResolvedCapture } from '../show/spreadCapture';

/**
 * Map capture specification and naming built on the shared `captureImage` and `spreadCapture` primitives: crisp VTT
 * battle-map resolution (up to 4096 px on the long side, capped by page render limits), single-page or seamless
 * two-page spread stitching.
 */

export const MAP_LONG_SIDE = 4096;
export const MAP_SPEC: CaptureSpec = { sharpness: 4, longSide: MAP_LONG_SIDE, quality: WEBP_QUALITY };

/** Default map name: `<Book> — p. <N>` for one page, or `<Book> — p. <L>–<R>` when spanning a two-page spread. */
export function mapName(book: string, pages: readonly number[]): string {
  const first = pages[0] ?? 0;
  const last = pages[pages.length - 1] ?? first;
  if (pages.length >= 2 && first !== last) {
    return t('reader.map.nameSpread', { book, left: first + 1, right: last + 1 });
  }
  return t('reader.map.name', { book, page: first + 1 });
}

export type ResolvedMapCapture = ResolvedCapture;
export const resolveMapCapture = resolveCapture;

/** Renders and stitches a resolved map capture from the clean MuPDF worker at one consistent scale. */
export function captureMap(
  document: Pick<PdfDocument, 'regionImage' | 'pageSize'>,
  capture: ResolvedMapCapture,
): Promise<ArrayBuffer> {
  return captureSlices(document, capture.slices, capture.totalWidth, capture.totalHeight, MAP_SPEC);
}
