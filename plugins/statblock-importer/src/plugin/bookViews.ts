/**
 * A book's views, each a panel or a window of its own on the one session of the book: the first is the book's own and
 * is named by the book's hash, as every panel of a book was before; a further view is named by the hash and its number
 * (`<hash>~2`). Pure.
 */

/** Views of one book at most, its own included. */
export const MOST_VIEWS = 3;

/** The name of view `number` of the book `sha256`. */
export function viewKey(sha256: string, number = 1): string {
  return number <= 1 ? sha256 : `${sha256}~${number}`;
}

/** The book and the number a view's name gives; the book's own view is number 1. */
export function viewOf(key: string): { readonly sha256: string; readonly number: number } {
  const at = key.lastIndexOf('~');
  const number = at < 0 ? 1 : Number(key.slice(at + 1));
  return at < 0 || !Number.isInteger(number) || number < 2 ? { sha256: key, number: 1 } : { sha256: key.slice(0, at), number };
}

/** The number of a new view of a book whose views `open` are shown, the lowest one free; `null` where it has as many as it may. */
export function freeView(open: readonly number[]): number | null {
  for (let number = 1; number <= MOST_VIEWS; number++) if (!open.includes(number)) return number;
  return null;
}
