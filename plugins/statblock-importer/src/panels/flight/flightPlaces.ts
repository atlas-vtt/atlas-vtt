import type { Rect } from '../panelGeometry';
import type { PanelShape } from '../panelShape';
import { fitInside, type EndLook } from './flightPath';

/**
 * Where a flight's ends stand on screen, read from the layer's elements. The page marks none of its parts for the
 * panel, so its pages are found by the stylesheet's classes: the reader's spread, or the skeleton of a book that opens.
 */

/** Where the reader lays its pages, and where a book's skeleton lays them while its PDF opens. */
const PAGES_AREA = '.asi-book-spread, .asi-book-opening__pages';
/** The block of the pages the reader shows, as large as they are drawn. */
export const PAGES_SHOWN = '.asi-book-spread__pages';
/** A page's place in the reader's spread, its side named (`single`, `left`, `right`), and a page shown in it. */
const SLOT = '.asi-book-slot';
const PAGE = '.asi-book-page';
/** Shown while the page or a page of it is not drawn yet; a reader's page is its paper until its canvas is drawn. */
const NOT_DRAWN = '.asi-book-opening, .asi-book-page__placeholder, .asi-reader-page > .asi-book-page__canvas:not([data-drawn])';
/** Over the pages of a book in its panel's standard view: the book's top row and the reader's bar (`bookOnly.gpu.test.ts`). */
export const STANDARD_CHROME = 100;
/** Corners of a page whose page is not there yet to ask. */
const PAGE_CORNER = 4;
/** A stash card's corner, a share of its width (`$stash-card-radius`). */
const CARD_CORNER = 0.09;

const boxOf = (box: DOMRect): Rect => ({ x: box.left, y: box.top, width: box.width, height: box.height });

const laidOut = (rect: Rect): boolean => rect.width > 0 && rect.height > 0;

/**
 * What `read` finds with `frame`'s own animations set at their end for the moment: a flight carrying the frame, turned
 * and scaled, ends with the frame where it is laid out. They go on as they were before anything is drawn.
 */
function asLaidOut<T>(frame: HTMLElement, read: () => T): T {
  const moving = (frame.getAnimations?.() ?? []).filter((each) => Number.isFinite(each.effect?.getComputedTiming().endTime));
  const times = moving.map((each) => each.currentTime);
  for (const each of moving) each.currentTime = Number(each.effect?.getComputedTiming().endTime);
  try {
    return read();
  } finally {
    moving.forEach((each, index) => { each.currentTime = times[index] ?? null; });
  }
}

/**
 * `element`'s box inside `frame`, `frame` standing in `box` as laid out: what the frame's own motion does to both is
 * taken out, so a frame half way through an entrance or a flight still says where its pages will stand. Null where it
 * is not laid out.
 */
export function boxInFrame(element: Element, frame: HTMLElement, box: Rect): Rect | null {
  return asLaidOut(frame, () => {
    const drawn = frame.getBoundingClientRect();
    const inner = element.getBoundingClientRect();
    if (drawn.width <= 0 || inner.width <= 0 || frame.offsetWidth <= 0) return null;
    const scale = frame.offsetWidth / drawn.width;
    return { x: box.x + (inner.left - drawn.left) * scale, y: box.y + (inner.top - drawn.top) * scale, width: inner.width * scale, height: inner.height * scale };
  });
}

/** Its box less its padding. */
function contentOf(element: Element, rect: Rect): Rect {
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  const side = (name: string): number => parseFloat(style?.getPropertyValue(`padding-${name}`) ?? '') || 0;
  const [top, right, bottom, left] = [side('top'), side('right'), side('bottom'), side('left')];
  return { x: rect.x + left, y: rect.y + top, width: Math.max(1, rect.width - left - right), height: Math.max(1, rect.height - top - bottom) };
}

/**
 * Where the pages of the panel in `frame` (laid out in `box`) stand: the reader's spread or the skeleton's pages, else,
 * before the page shows either, the box under a standard view's bars.
 */
function pagesArea(frame: HTMLElement, box: Rect): Rect {
  const area = frame.querySelector(PAGES_AREA);
  const found = area && boxInFrame(area, frame, box);
  if (area && found) return contentOf(area, found);
  const chrome = Math.min(STANDARD_CHROME, box.height / 2);
  return { x: box.x, y: box.y + chrome, width: box.width, height: box.height - chrome };
}

/**
 * The page a book's cover lands on in `frame`: its one page, else the right page of its spread (the cover itself on
 * the first spread), or the left one where the right has no page, as on a last page alone. Null before the reader
 * lays out its pages.
 */
function landingPage(frame: HTMLElement): Element | null {
  const slots = [...frame.querySelectorAll<HTMLElement>(SLOT)];
  const on = (side: string): Element | null => slots.find((slot) => slot.dataset.side === side)?.querySelector(PAGE) ?? null;
  return on('single') ?? on('right') ?? on('left');
}

/**
 * Where a book's cover, `ratio` its width over its height, ends on the panel in `frame` laid out in `box`: on the page
 * it lands on (`landingPage`) once the reader shows it. Before that, in its pages' `shape` (book only) the panel is its
 * pages, one or two and the spine, and the cover heads for that page of them; in the standard view, for the middle of
 * where the pages will stand, at the cover's shape.
 */
export function landingBox(frame: HTMLElement, box: Rect, shape: PanelShape | null, ratio: number): Rect {
  const page = landingPage(frame);
  const found = page && boxInFrame(page, frame, box);
  if (found && laidOut(found)) return found;
  if (shape && shape.gap > 0) return { x: box.x + (box.width + shape.gap) / 2, y: box.y, width: (box.width - shape.gap) / 2, height: box.height };
  if (shape) return box;
  return fitInside(pagesArea(frame, box), ratio);
}

/** Where in its margin a page's paper is read: a share of its width and height from its top left corner. */
const MARGIN = 0.03;

/**
 * The paper of the page a cover lands on in `frame` where that page lies in a spread of two, read from its render:
 * there the cover gives way to it through its plain paper, so no frame shows the cover's picture and the page's text
 * at once. Null on one page, where it gives way straight to the page.
 */
export function landingPaper(frame: HTMLElement): string | null {
  const page = landingPage(frame);
  if (!page || page.closest(`${SLOT}[data-side="single"]`)) return null;
  const canvas = page.querySelector<HTMLCanvasElement>('canvas[data-drawn]');
  const pixel = canvas?.getContext('2d')?.getImageData(Math.floor(canvas.width * MARGIN), Math.floor(canvas.height * MARGIN), 1, 1).data;
  return pixel ? `rgb(${pixel[0] ?? 255}, ${pixel[1] ?? 255}, ${pixel[2] ?? 255})` : 'rgb(255, 255, 255)';
}

/** Whether the page in `frame` has drawn what it shows: it has content, and neither a skeleton nor a page waiting for its picture. */
export function pagesDrawn(host: HTMLElement): boolean {
  return host.childElementCount > 0 && host.querySelector(NOT_DRAWN) === null;
}

/** How a panel's pages look at a flight's end: the outer corners of the page it lands on. */
export function pagesLook(frame: HTMLElement, shaped: boolean): EndLook {
  const page = landingPage(frame) ?? (shaped ? frame : null);
  const style = page && page.ownerDocument.defaultView?.getComputedStyle(page);
  // A page of a spread has square corners at the spine: its outer ones are the larger.
  const corner = Math.max(parseFloat(style?.borderTopLeftRadius ?? ''), parseFloat(style?.borderTopRightRadius ?? ''));
  return { corner: Number.isFinite(corner) ? corner : PAGE_CORNER, framed: false };
}

/** Where the stash card of panel `id` stands now, and how it looks; null where it is not laid out. */
export function stashEnd(layer: HTMLElement, id: number): { rect: Rect; look: EndLook } | null {
  const card = layer.querySelector(`.asi-stash__card[data-panel="${id}"]`);
  const rect = card && boxOf(card.getBoundingClientRect());
  return rect && laidOut(rect) ? { rect, look: { corner: CARD_CORNER * rect.width, framed: true } } : null;
}

/** How a cover on Atlas's Books tab looks: the corners Atlas gives a control. */
export function atlasCardLook(doc: Document): EndLook {
  const corner = parseFloat(doc.defaultView?.getComputedStyle(doc.body).getPropertyValue('--radius-m') ?? '');
  return { corner: Number.isFinite(corner) ? corner : PAGE_CORNER * 2, framed: false };
}
