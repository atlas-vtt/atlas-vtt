import type { NoteHit } from '../../read/noteHits';
import type { HeadingHit, TextLineHit } from '../../read/searchModel';
import type { ShelfBookResult } from '../../shelf/shelfSearch';
import { hitKey, noteKey } from '../read/find/findList';

/**
 * The search of the library's text as the rows of one list: each book that holds the search, the notes on its
 * highlights that hold it and its best few results under it, and a row that shows all of them, or fewer again. Every row is a stop of the keys. Each row's height is
 * fixed, so where any row stands is known without measuring one.
 */

export type ShelfHit = HeadingHit | TextLineHit;

export type LibraryRow =
  | { readonly kind: 'book'; readonly key: string; readonly book: ShelfBookResult; readonly first: boolean }
  | { readonly kind: 'hit'; readonly key: string; readonly sha256: string; readonly hit: ShelfHit | NoteHit }
  /** `more`: how many results the book holds that its rows do not show; `0` once all are shown, and the row shows fewer. */
  | { readonly kind: 'more'; readonly key: string; readonly sha256: string; readonly more: number };

/** A book's row, and the room over it that sets it apart from the book before; a result's row and the row that shows more. */
export const BOOK_ROW = 44;
export const BOOK_GAP = 8;
export const HIT_ROW = 30;
/** A note hit's row: the words found and, under them, the highlight. */
export const NOTE_ROW = 46;

/** The room a row takes in the list: a book's with the room over it but for the first. */
export function rowHeight(row: LibraryRow): number {
  if (row.kind === 'book') return row.first ? BOOK_ROW : BOOK_GAP + BOOK_ROW;
  return row.kind === 'hit' && row.hit.kind === 'note' ? NOTE_ROW : HIT_ROW;
}

/** Where a row that takes its room from `start` stands: a book's below the room over it. */
export function rowTop(row: LibraryRow, start: number): number {
  return row.kind === 'book' && !row.first ? start + BOOK_GAP : start;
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
    for (const hit of book.notes) rows.push({ kind: 'hit', key: `book:${sha256}:${noteKey(hit)}`, sha256, hit });
    const whole = asked.has(sha256) ? all.get(sha256) : undefined;
    const hits = whole ?? book.top;
    for (const hit of hits) rows.push({ kind: 'hit', key: `book:${sha256}:${hit.near ? 'similar:' : ''}${hitKey(hit)}`, sha256, hit });
    const more = whole ? 0 : book.count - book.notes.length - book.top.length;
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
