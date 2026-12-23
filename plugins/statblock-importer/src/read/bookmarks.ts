import type { StatblockName } from './bookSearch';

/** The pages of a book the user marked to come back to: zero-based, in order, each once. Pure. */

/** `bookmarks` with `page` marked, or no longer marked where it was. */
export function toggledBookmark(bookmarks: readonly number[], page: number): readonly number[] {
  return bookmarks.includes(page) ? bookmarks.filter((each) => each !== page) : [...bookmarks, page].sort((a, b) => a - b);
}

/** Bookmarks read back from a file: the whole pages of the book among them, in order, each once; none where there are none. */
export function bookmarksOf(value: unknown, pageCount: number): readonly number[] {
  if (!Array.isArray(value)) return [];
  const pages = value.filter((page: unknown): page is number => typeof page === 'number' && Number.isInteger(page) && page >= 0 && page < pageCount);
  return [...new Set(pages)].sort((a, b) => a - b);
}

/**
 * The bookmark of the pages in view (`pages`, never none): the marked page among them, else their first, where a mark
 * goes. So a spread has one bookmark, whichever of its pages the viewer was turned to.
 */
export function bookmarkInView(bookmarks: readonly number[], pages: readonly number[]): { readonly page: number; readonly marked: boolean } {
  const marked = pages.find((page) => bookmarks.includes(page));
  return { page: marked ?? pages[0] ?? 0, marked: marked !== undefined };
}

/** The names the user gave bookmarks, by page; a bookmark without one has none here. */
export type BookmarkNames = Readonly<Record<number, string>>;

/** A name the user gives (a bookmark's, a highlight's) is one line of this length at most. */
export const GIVEN_NAME_MAX = 120;

/** A name as it is kept: one trimmed line of bounded length; empty where it is no name. */
export function keptName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, GIVEN_NAME_MAX);
}

/** `names` with `page` named `name`, as it is kept; no entry for an empty one. */
export function namedBookmark(names: BookmarkNames, page: number, name: string): BookmarkNames {
  const kept = keptName(name);
  const { [page]: _before, ...rest } = names;
  return kept === '' ? rest : { ...rest, [page]: kept };
}

/** Names read back from a file: those of the pages still marked, as `namedBookmark` keeps them. */
export function bookmarkNamesOf(value: unknown, bookmarks: readonly number[]): BookmarkNames {
  if (typeof value !== 'object' || value === null) return {};
  return bookmarks.reduce<BookmarkNames>((names, page) => {
    const name: unknown = (value as Record<string, unknown>)[String(page)];
    return typeof name === 'string' ? namedBookmark(names, page, name) : names;
  }, {});
}

export interface BookmarkEntry {
  readonly page: number;
  /** The name the user gave it, else the name of the first statblock on the page, where it has one. */
  readonly name: string | null;
  /** The name the user gave it, to type on: empty where they gave none. */
  readonly given: string;
}

/** The book's bookmarks as listed: each page with its name, or with the first statblock on it where the book has statblocks. */
export function bookmarkEntries(bookmarks: readonly number[], names: BookmarkNames, statblocks: readonly StatblockName[]): BookmarkEntry[] {
  return bookmarks.map((page) => ({ page, name: names[page] ?? statblocks.find((statblock) => statblock.page === page)?.name ?? null, given: names[page] ?? '' }));
}
