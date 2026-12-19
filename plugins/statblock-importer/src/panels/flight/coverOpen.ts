import type { Rect } from '../panelGeometry';

/**
 * A book opening on two pages opens as a closed book does: its flying cover comes down on the right page as the book's
 * front, with no page beside it, and the reader turns it open over the spine, its back the left page. The flight and
 * the reader meet only here, on the reader's elements, as the flight finds its pages by them (`flightPlaces.ts`).
 */

/** Asked of the reader's turning layer as a flight brings a cover down on two pages; cancelled where it opens from it. */
export const COVER_OPEN = 'asi-cover-open';

export interface CoverOpen {
  /** The cover's decoded picture, which the flight draws covering its page from the middle. */
  readonly picture: HTMLImageElement;
  /** Where the cover is drawn on screen as the reader takes it. */
  readonly from: Rect;
  /** How long it takes from there to lie on its page. */
  readonly settleMs: number;
}

/** A spread whose left and right page are both there, and the layer a leaf turns in over it. */
const TWO_PAGES = '.asi-book-spread__layer:has(> .asi-book-slot[data-side="left"] .asi-book-page):has(> .asi-book-slot[data-side="right"] .asi-book-page)';
const LEAF_LAYER = '.asi-page-turn';

/** Marks a panel whose book comes in closed: its spread's left page is not shown (`_flight.scss`). */
export const SHUT = 'coverShut';
/** Marks a panel whose book goes out closed: none of its pages is shown (`_flight.scss`). */
export const CLOSED = 'coverClosed';

/** Whether `frame` shows a spread of two pages. */
export const onTwoPages = (frame: HTMLElement): boolean => frame.querySelector(TWO_PAGES) !== null;

/** Hands `cover` to the two pages in `frame`; whether the reader took it and draws the cover from now on. */
export function handCover(frame: HTMLElement, cover: CoverOpen): boolean {
  const layer = frame.querySelector(`${TWO_PAGES} > ${LEAF_LAYER}`);
  return layer !== null && !layer.dispatchEvent(new CustomEvent<CoverOpen>(COVER_OPEN, { cancelable: true, detail: cover }));
}

/** The cover an open event carries; null for any other event. */
export function coverOf(event: Event): CoverOpen | null {
  const detail: unknown = 'detail' in event ? event.detail : null;
  return detail !== null && typeof detail === 'object' && 'picture' in detail && 'from' in detail && 'settleMs' in detail ? (detail as CoverOpen) : null;
}

/**
 * `picture` cut to a page `width` by `height` CSS pixels on a screen of `scale`, as the flight's face shows it there:
 * covering it from its middle, cropped, never stretched. Null where it cannot be drawn.
 */
export function cutCover(picture: HTMLImageElement, width: number, height: number, scale: number): ImageBitmap | null {
  const [w, h] = [picture.naturalWidth, picture.naturalHeight];
  const [cw, ch] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
  if (w <= 0 || h <= 0 || width <= 0 || height <= 0) return null;
  const ratio = width / height;
  const [sw, sh] = w / h > ratio ? [h * ratio, h] : [w, w / ratio];
  const canvas = new OffscreenCanvas(cw, ch);
  const pen = canvas.getContext('2d');
  if (!pen) return null;
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(picture, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, cw, ch);
  return canvas.transferToImageBitmap();
}
