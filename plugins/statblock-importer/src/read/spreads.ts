import type { Rect } from '../geometry/rect';

/**
 * The book as it opens: the first page alone on the right, then pages side by side ([1, 2],
 * [3, 4], …), or one page at a time; and the squares and boxes drawn on a page. Pure.
 */

/** Two pages side by side, or one page at a time. */
export type PageLayout = 'spread' | 'single';

/** The spread a zero-based page is on. */
export function spreadOfPage(page: number): number {
  return Math.floor((Math.max(0, page) + 1) / 2);
}

export function spreadCount(pageCount: number): number {
  return pageCount > 0 ? spreadOfPage(pageCount - 1) + 1 : 0;
}

/** The pages of a spread, left to right; the first spread and a last odd page stand alone. */
export function spreadPages(spread: number, pageCount: number): readonly number[] {
  if (spread <= 0) return pageCount > 0 ? [0] : [];
  return [spread * 2 - 1, spread * 2].filter((page) => page < pageCount);
}

/** Every spread of the book. */
export function spreads(pageCount: number): readonly (readonly number[])[] {
  return Array.from({ length: spreadCount(pageCount) }, (_, spread) => spreadPages(spread, pageCount));
}

/** The view `page` is shown in: its spread, or the page itself. */
export function viewOf(page: number, layout: PageLayout): number {
  return layout === 'spread' ? spreadOfPage(page) : Math.max(0, page);
}

export function viewCount(pageCount: number, layout: PageLayout): number {
  return layout === 'spread' ? spreadCount(pageCount) : Math.max(0, pageCount);
}

/** The pages of a view, left to right. */
export function viewPages(view: number, pageCount: number, layout: PageLayout): readonly number[] {
  if (layout === 'spread') return spreadPages(view, pageCount);
  return view >= 0 && view < pageCount ? [view] : [];
}

/** The view's page slots, left to right: the spread's two, the first spread's left one empty, or the page alone. */
export function viewSlots(view: number, pageCount: number, layout: PageLayout): readonly (number | null)[] {
  const pages = viewPages(view, pageCount, layout);
  if (layout === 'single') return [pages[0] ?? null];
  return view === 0 ? [null, pages[0] ?? null] : [pages[0] ?? null, pages[1] ?? null];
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
