import type { NoteHit } from '../../read/noteHits';
import type { HeadingHit, TextLineHit } from '../../read/searchModel';
import { cleanTitle, isContentsLine } from '../../read/snippetClean';
import { lineOf, type ShelfBookResult } from '../../shelf/shelfSearch';
import { noteKey } from '../read/find/findList';

/**
 * The search of the library's text as the rows of one list, an index of each book that holds the search: the book,
 * the notes on its highlights that hold it, its sections (titles found on its pages, each title once), its pages (one
 * row a page, with how many of its lines hold the search), and a row that shows all of them, or fewer again. Every row
 * is a stop of the keys. Each row's height is fixed, so where any row stands is known without measuring one.
 */

export type ShelfHit = HeadingHit | TextLineHit;

/** A book's results grouped as the list shows them: a section, a page, or the lines of its table of contents. */
export type HitGroup =
  /** `pages`: how many pages a title of this name stands on. */
  | { readonly kind: 'section'; readonly key: string; readonly hit: HeadingHit; readonly pages: number }
  /** `count`: the lines of the page that hold the search; `contents`, the lines of a table of contents, gathered into one row. */
  | { readonly kind: 'page'; readonly key: string; readonly hit: TextLineHit; readonly count: number; readonly contents: boolean };

export type LibraryRow =
  | { readonly kind: 'book'; readonly key: string; readonly book: ShelfBookResult; readonly first: boolean }
  | { readonly kind: 'note'; readonly key: string; readonly sha256: string; readonly hit: NoteHit }
  | (HitGroup & { readonly sha256: string })
  /** `more`: how many results the book holds that its rows do not show; `0` once all are shown, and the row shows fewer. */
  | { readonly kind: 'more'; readonly key: string; readonly sha256: string; readonly more: number };

/** A book's row: its cover and name; the room over it that sets it apart from the book before; any other row. */
export const BOOK_ROW = 64;
export const BOOK_GAP = 16;
export const HIT_ROW = 30;
/** A note hit's row: the words found and, under them, the highlight. */
export const NOTE_ROW = 46;

/** The room a row takes in the list: a book's with the room over it but for the first. */
export function rowHeight(row: LibraryRow): number {
  if (row.kind === 'book') return row.first ? BOOK_ROW : BOOK_GAP + BOOK_ROW;
  return row.kind === 'note' ? NOTE_ROW : HIT_ROW;
}

/** Where a row that takes its room from `start` stands: a book's below the room over it. */
export function rowTop(row: LibraryRow, start: number): number {
  return row.kind === 'book' && !row.first ? start + BOOK_GAP : start;
}

const near = (hit: ShelfHit): string => (hit.near ? 'similar:' : '');

/**
 * `hits` of one book as its rows group them, in the order they come: each title once, however many pages it heads; a
 * page's lines in one row, without its titles' own lines; a table of contents' lines in one row, last, where the book
 * has no title that holds the search, and none where it has, as an entry of the contents only points to that title's
 * page.
 * `pageLines` counts a page's lines where `hits` holds only the first of them.
 */
export function hitGroups(hits: readonly ShelfHit[], pageLines?: ReadonlyMap<number, number>): HitGroup[] {
  const titles = hits.filter((hit): hit is HeadingHit => hit.kind === 'heading');
  const titled = new Set(titles.map(lineOf));
  const groups = new Map<string, { group: HitGroup; pages: Set<number>; count: number }>();
  for (const hit of hits) {
    if (hit.kind === 'heading') {
      const key = `section:${near(hit)}${cleanTitle(hit.title).toLocaleLowerCase()}`;
      const known = groups.get(key);
      if (known) known.pages.add(hit.page);
      else groups.set(key, { group: { kind: 'section', key, hit, pages: 1 }, pages: new Set([hit.page]), count: 0 });
      continue;
    }
    if (titled.has(lineOf(hit))) continue;
    const contents = isContentsLine(hit.parts);
    if (contents && titles.length > 0) continue;
    const key = contents ? `contents:${near(hit)}` : `page:${near(hit)}${hit.page}`;
    const known = groups.get(key);
    if (known) known.count++;
    else groups.set(key, { group: { kind: 'page', key, hit, count: 0, contents }, pages: new Set([hit.page]), count: 1 });
  }
  const listed = [...groups.values()].map(({ group, pages, count }): HitGroup => {
    if (group.kind === 'section') return { ...group, pages: pages.size };
    return { ...group, count: group.contents ? count : pageLines?.get(group.hit.page) ?? count };
  });
  // The contents' row says least: it comes last.
  return [...listed.filter((group) => group.kind !== 'page' || !group.contents), ...listed.filter((group) => group.kind === 'page' && group.contents)];
}

/**
 * The rows of `books`: a book whose every result was asked for (`all`) lists them, once they are there, with a row
 * that shows its best few again; any other lists its best few, with a row that shows the rest where it holds more.
 */
export function libraryRows(books: readonly ShelfBookResult[], all: ReadonlyMap<string, readonly ShelfHit[]>, asked: ReadonlySet<string>): LibraryRow[] {
  const rows: LibraryRow[] = [];
  for (const book of books) {
    const { sha256 } = book;
    rows.push({ kind: 'book', key: `book:${sha256}`, book, first: rows.length === 0 });
    for (const hit of book.notes) rows.push({ kind: 'note', key: `book:${sha256}:${noteKey(hit)}`, sha256, hit });
    const whole = asked.has(sha256) ? all.get(sha256) : undefined;
    for (const group of hitGroups(whole ?? book.byPage, whole ? undefined : book.pageLines)) rows.push({ ...group, key: `book:${sha256}:${group.key}`, sha256 });
    const more = whole ? 0 : book.count - book.notes.length - book.shown;
    if (whole || more > 0) rows.push({ kind: 'more', key: `more:${sha256}`, sha256, more });
  }
  return rows;
}

/** Where each row begins, from the list's top, and the list's whole height last. */
export function rowStarts(rows: readonly LibraryRow[]): number[] {
  const starts = [0];
  for (const row of rows) starts.push((starts.at(-1) ?? 0) + rowHeight(row));
  return starts;
}

/** The first row that ends below `top`; `rows` where none does. */
export function rowAt(starts: readonly number[], top: number): number {
  let [low, high] = [0, starts.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((starts[middle + 1] ?? Infinity) > top) high = middle;
    else low = middle + 1;
  }
  return low;
}
