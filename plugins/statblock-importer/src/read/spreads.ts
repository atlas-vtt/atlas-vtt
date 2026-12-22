import type { Rect } from '../geometry/rect';

/**
 * How a book's pages stand: two side by side, the first page alone on the right ([1], [2, 3], …) or paired with the
 * second ([1, 2], [3, 4], …), or one page at a time; and the squares and boxes drawn on a page. Pure.
 */

/** Two pages side by side, or one page at a time. */
export type PageLayout = 'spread' | 'single';

/** How a book's pages are laid out, and in two pages, whether the first page stands alone or has the second beside it. */
export interface Paging {
  readonly layout: PageLayout;
  readonly firstPagePaired: boolean;
}

function spreadOfPage(page: number, firstPagePaired: boolean): number {
  const at = Math.max(0, page);
  return Math.floor((firstPagePaired ? at : at + 1) / 2);
}

function spreadCount(pageCount: number, firstPagePaired: boolean): number {
  return pageCount > 0 ? spreadOfPage(pageCount - 1, firstPagePaired) + 1 : 0;
}

/** The pages of a spread, left to right; a first page alone and a last page left over stand alone. */
function spreadPages(spread: number, pageCount: number, firstPagePaired: boolean): readonly number[] {
  if (spread < 0) return [];
  const first = firstPagePaired ? spread * 2 : spread * 2 - 1;
  return [first, first + 1].filter((page) => page >= 0 && page < pageCount);
}

/** The view `page` is shown in: its spread, or the page itself. */
export function viewOf(page: number, paging: Paging): number {
  return paging.layout === 'spread' ? spreadOfPage(page, paging.firstPagePaired) : Math.max(0, page);
}

export function viewCount(pageCount: number, paging: Paging): number {
  return paging.layout === 'spread' ? spreadCount(pageCount, paging.firstPagePaired) : Math.max(0, pageCount);
}

/** The pages of a view, left to right. */
export function viewPages(view: number, pageCount: number, paging: Paging): readonly number[] {
  if (paging.layout === 'spread') return spreadPages(view, pageCount, paging.firstPagePaired);
  return view >= 0 && view < pageCount ? [view] : [];
}

/**
 * The view's page slots, left to right: the spread's two, or the page alone. A first page alone stands in the right
 * slot, the left one empty; a last page left over stands in the left one.
 */
export function viewSlots(view: number, pageCount: number, paging: Paging): readonly (number | null)[] {
  const pages = viewPages(view, pageCount, paging);
  if (paging.layout === 'single') return [pages[0] ?? null];
  return view === 0 && !paging.firstPagePaired ? [null, pages[0] ?? null] : [pages[0] ?? null, pages[1] ?? null];
}

/** Whether `page` stands in a spread's left slot. */
export function onLeft(page: number, paging: Paging): boolean {
  return paging.layout === 'spread' && page % 2 === (paging.firstPagePaired ? 0 : 1);
}

export interface PagePoint {
  readonly x: number;
  readonly y: number;
}

/** The page point under the screen point `client` on a page shown at `bounds`; `page` is the page's size in points. */
export function pointIn(client: PagePoint, bounds: { readonly left: number; readonly top: number; readonly width: number; readonly height: number }, page: { readonly width: number; readonly height: number }): PagePoint {
  if (bounds.width <= 0 || bounds.height <= 0) return { x: 0, y: 0 };
  return { x: ((client.x - bounds.left) / bounds.width) * page.width, y: ((client.y - bounds.top) / bounds.height) * page.height };
}

/**
 * The square a drag from `origin` to `to` draws, in page points: as large as the drag's longer
 * side, towards where the pointer went, and no larger than the page leaves room for.
 */
export function squareFrom(origin: PagePoint, to: PagePoint, page: { readonly width: number; readonly height: number }): Rect {
  const x = Math.min(Math.max(origin.x, 0), page.width);
  const y = Math.min(Math.max(origin.y, 0), page.height);
  const right = to.x >= x;
  const down = to.y >= y;
  const room = Math.min(right ? page.width - x : x, down ? page.height - y : y);
  const side = Math.min(Math.max(Math.abs(to.x - x), Math.abs(to.y - y)), room);
  const x0 = right ? x : x - side;
  const y0 = down ? y : y - side;
  return [x0, y0, x0 + side, y0 + side];
}

/** The rectangle a drag from `origin` to `to` draws, in page points, kept on the page. */
export function rectFrom(origin: PagePoint, to: PagePoint, page: { readonly width: number; readonly height: number }): Rect {
  const x = (value: number): number => Math.min(Math.max(value, 0), page.width);
  const y = (value: number): number => Math.min(Math.max(value, 0), page.height);
  return [Math.min(x(origin.x), x(to.x)), Math.min(y(origin.y), y(to.y)), Math.max(x(origin.x), x(to.x)), Math.max(y(origin.y), y(to.y))];
}
