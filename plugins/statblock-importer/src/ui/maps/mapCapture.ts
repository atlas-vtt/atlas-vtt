import type { PdfDocument } from '../../book/pdfDocument';
import { t } from '../../i18n';
import { captureSlices, renderSlicesCanvas, WEBP_QUALITY, type CaptureSpec, type QuarterTurns } from '../show/captureImage';
import { resolveCapture, type ResolvedCapture } from '../show/spreadCapture';

/**
 * Map capture specification and naming built on the shared `captureImage` and `spreadCapture` primitives: crisp VTT
 * battle-map resolution (up to 4096 px on the long side, capped by page render limits), single-page or seamless
 * two-page spread stitching, plus lightweight live preview rendering for rotation checks before saving.
 */

export const MAP_LONG_SIDE = 4096;
export const MAP_SPEC: CaptureSpec = { sharpness: 4, longSide: MAP_LONG_SIDE, quality: WEBP_QUALITY };
export const MAP_PREVIEW_SPEC: CaptureSpec = { sharpness: 1, longSide: 640, quality: 0.85 };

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

/** Renders, stitches, and rotates a resolved map capture from the clean MuPDF worker at one consistent scale. */
export function captureMap(
  document: Pick<PdfDocument, 'regionImage' | 'pageSize'>,
  capture: ResolvedMapCapture,
  rotation: QuarterTurns = 0,
): Promise<ArrayBuffer> {
  return captureSlices(document, capture.slices, capture.totalWidth, capture.totalHeight, MAP_SPEC, rotation);
}

/** Renders a lightweight stitched `OffscreenCanvas` preview of a map selection so the user can rotate it before saving. */
export function captureMapPreview(
  document: Pick<PdfDocument, 'regionImage' | 'pageSize'>,
  capture: ResolvedMapCapture,
): Promise<OffscreenCanvas | null> {
  if (typeof OffscreenCanvas === 'undefined' || capture.slices.length === 0) return Promise.resolve(null);
  return renderSlicesCanvas(document, capture.slices, capture.totalWidth, capture.totalHeight, MAP_PREVIEW_SPEC);
}
