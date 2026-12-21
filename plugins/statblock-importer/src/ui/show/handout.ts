import type { AtlasPlayerView } from '../../atlas/atlasPlayerView';
import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import type { PageBitmap } from '../../worker/protocol';
import type { PageSize } from '../read/placed';
import { maxPageScale } from '../read/spreadZoom';

/**
 * A piece of a page as the players see it: drawn from the PDF, so sharp at any zoom and without what the reader lays
 * over the page, encoded as WebP (PNG where the browser cannot write WebP), and handed to Atlas's player view.
 */

/** Pixels per point of a page at 100 %, as readers of PDFs take it: 96 CSS pixels to the inch, which has 72 points. */
const AT_100 = 96 / 72;
/** A handout is drawn three times as large as at 100 %, so a table's screen or a player's zoom still reads it clean. */
const SHARPNESS = 3;
/** The picture's longer side at most, in pixels: larger is only slower to send to an online table. */
export const LONG_SIDE = 2400;
/** WebP's quality, where small print stays clean of the encoder's smudges (`showArea`'s comparison). */
export const WEBP_QUALITY = 0.92;

/** The render scale of an area of a page, in pixels per point: three times 100 %, its long side 2,400 pixels at most, never past a page's own render. */
export function handoutScale(rect: Rect, page: PageSize): number {
  const long = Math.max(rect[2] - rect[0], rect[3] - rect[1], 1);
  return Math.min(SHARPNESS * AT_100, LONG_SIDE / long, maxPageScale(page));
}

/** What the players' handout is called: the book and the page's number as the reader shows it. */
export function handoutName(book: string, page: number): string {
  return t('reader.show.name', { book, page: page + 1 });
}

/** `bitmap` as WebP bytes, or PNG where the browser writes no WebP (`convertToBlob` falls back to PNG). */
export async function encodeHandout(bitmap: PageBitmap, quality = WEBP_QUALITY): Promise<ArrayBuffer> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No drawing surface for the handout.');
  if (bitmap.bitmap) context.drawImage(bitmap.bitmap, 0, 0);
  else if (bitmap.rgba) context.putImageData(new ImageData(new Uint8ClampedArray(bitmap.rgba), bitmap.width, bitmap.height), 0, 0);
  return (await canvas.convertToBlob({ type: 'image/webp', quality })).arrayBuffer();
}

/** An area of a page of the book; for a picture, its own images (`PagePicture.draws`), shown without what lies over them. */
export interface PageArea {
  readonly page: number;
  readonly rect: Rect;
  readonly draws?: readonly number[];
}

/** Draws `area` from the PDF in its worker, encodes it and shows it to the players under `name`: whether they are shown it. */
export async function showArea(document: Pick<PdfDocument, 'regionImage' | 'pageSize'>, playerView: AtlasPlayerView, area: PageArea, name: string): Promise<boolean> {
  const bitmap = await document.regionImage(area.page, area.rect, handoutScale(area.rect, document.pageSize(area.page)), area.draws);
  let bytes: ArrayBuffer;
  try {
    bytes = await encodeHandout(bitmap);
  } finally {
    bitmap.bitmap?.close();
  }
  return playerView.showImage(bytes, name);
}
