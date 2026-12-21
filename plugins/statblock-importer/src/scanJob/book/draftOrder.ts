import type { Rect } from '../../geometry/rect';

/** Where statblocks stand in a book and what a new one of a draft is called. Pure. */

/** Boxes whose left sides are less than this many points apart stand in one column. */
const SAME_COLUMN = 12;

/** Whether a box at `a` is read before one at `b` on the same page: the column to the left first, down a column. */
function readsBefore(a: Rect, b: Rect): boolean {
  return a[0] < b[0] - SAME_COLUMN || (a[0] < b[0] + SAME_COLUMN && a[1] < b[1]);
}

/** The order of statblocks in the book: by page, and in reading order on a page. */
export function bookOrder(a: { readonly page: number; readonly rect: Rect }, b: { readonly page: number; readonly rect: Rect }): number {
  if (a.page !== b.page) return a.page - b.page;
  return readsBefore(a.rect, b.rect) ? -1 : readsBefore(b.rect, a.rect) ? 1 : 0;
}

/** Where a statblock on `page` at `rect` stands among `statblocks`, which are in the book's order. */
export function bookIndex(statblocks: readonly { readonly page: number; readonly rect: Rect }[], page: number, rect: Rect): number {
  const next = statblocks.findIndex((statblock) => statblock.page > page || (statblock.page === page && readsBefore(rect, statblock.rect)));
  return next < 0 ? statblocks.length : next;
}

/** `<prefix>1`, `<prefix>2`, …: the first number none of `ids` has, from one more than there are. */
export function freeId(prefix: string, ids: readonly string[], from = ids.length + 1): string {
  const taken = new Set(ids);
  let index = from;
  while (taken.has(`${prefix}${index}`)) index++;
  return `${prefix}${index}`;
}
