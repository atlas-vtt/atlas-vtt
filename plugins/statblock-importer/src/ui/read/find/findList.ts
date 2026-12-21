import type { NoteHit } from '../../../read/noteHits';
import type { BookSearchHit, BookSearchResult, ContentsHit, HeadingHit, PageTextGroup, SnippetPart, TextLineHit } from '../../../read/searchModel';
import type { ShelfBookResult } from '../../../shelf/shelfSearch';

/**
 * The search's results as the rows of one list: what leads, under which heading, and where each result stands. The
 * list is made of parts (the rows over the text, the user's notes, the text, what is only similar, the other books),
 * each made apart and kept while what it shows stays the same, so a key typed over a list of thousands of lines makes
 * anew only the few rows that changed.
 */

export type FindSection = 'statblocks' | 'titles' | 'notes' | 'text' | 'similar' | 'books';

/** Another book of the library that holds the search: a result itself, which opens that book on its own list. */
export interface BookRowHit {
  readonly kind: 'book';
  readonly sha256: string;
  readonly title: string;
  readonly count: number;
}

/** Whatever the list can stand on and go to. */
export type FindHit = BookSearchHit | NoteHit | BookRowHit;

export type FindRow =
  | { readonly kind: 'section'; readonly key: string; readonly section: FindSection; readonly count: number }
  | { readonly kind: 'page'; readonly key: string; readonly page: number; readonly count: number }
  /** `at` counts within the row's part. `book` names the other book the result is in: its row says its page itself. */
  | { readonly kind: 'hit'; readonly key: string; readonly hit: FindHit; readonly at: number; readonly book?: string };

/** A part of the list: its rows, its results in the order they are walked, and each result's row. */
export interface FindPart {
  readonly rows: readonly FindRow[];
  readonly hits: readonly FindHit[];
  readonly rowOf: readonly number[];
}

export interface FindList {
  readonly rows: readonly FindRow[];
  readonly hits: readonly FindHit[];
  /** The parts in the order they are listed. */
  readonly parts: readonly FindPart[];
}

export const NO_PART: FindPart = { rows: [], hits: [], rowOf: [] };
export const NO_RESULTS: FindList = { rows: [], hits: [], parts: [] };

const ROW_KEY_INDEX = new WeakMap<readonly FindRow[], Map<string, number>>();

/** O(1) lookup of a row's index by its key, lazily indexed per `rows` array. */
export function rowIndexOfKey(rows: readonly FindRow[], key: string): number {
  let index = ROW_KEY_INDEX.get(rows);
  if (!index) {
    index = new Map<string, number>();
    for (let i = 0; i < rows.length; i++) {
      const k = rows[i]!.key;
      if (!index.has(k)) index.set(k, i);
    }
    ROW_KEY_INDEX.set(rows, index);
  }
  return index.get(key) ?? -1;
}

function partOf(): { rows: FindRow[]; hits: FindHit[]; rowOf: number[]; add: (key: string, hit: FindHit, book?: string) => void } {
  const rows: FindRow[] = [];
  const hits: FindHit[] = [];
  const rowOf: number[] = [];
  return {
    rows, hits, rowOf,
    add: (key, hit, book) => {
      rowOf.push(rows.length);
      rows.push({ kind: 'hit', key, hit, at: hits.length, ...(book === undefined ? {} : { book }) });
      hits.push(hit);
    },
  };
}

/** A result's name among the rows of its book: the same while rows come in around it, so its row and the cursor on it are kept. */
export function hitKey(hit: HeadingHit | ContentsHit | TextLineHit): string {
  return hit.kind === 'text' ? `text:${hit.page}:${hit.line}` : `${hit.kind}:${hit.page}:${hit.place.top ?? ''}:${hit.title}`;
}

/** Contents entries and page headings as one list of titles, the closest match first; of two as close, the outline's leads. */
export function titlesOf(contents: readonly ContentsHit[], headings: readonly HeadingHit[]): (ContentsHit | HeadingHit)[] {
  return [...contents, ...headings].sort((a, b) => a.rank - b.rank);
}

/** The rows over the text: the page a number names, the statblocks and the titles found as typed. */
export function headPart(result: Pick<BookSearchResult, 'page' | 'statblocks' | 'contents' | 'headings'>): FindPart {
  const part = partOf();
  const seen = new Set<string>();
  const add = (name: string, hit: BookSearchHit): void => {
    let key = name;
    while (seen.has(key)) key += '+';
    seen.add(key);
    part.add(key, hit);
  };
  if (result.page) add(`page:${result.page.page}`, result.page);
  if (result.statblocks.length > 0) {
    part.rows.push({ kind: 'section', key: 'section:statblocks', section: 'statblocks', count: result.statblocks.length });
    for (const hit of result.statblocks) add(`statblock:${hit.id}`, hit);
  }
  const titles = titlesOf(result.contents, result.headings).filter((title) => !title.near);
  if (titles.length > 0) {
    part.rows.push({ kind: 'section', key: 'section:titles', section: 'titles', count: titles.length });
    for (const hit of titles) add(hitKey(hit), hit);
  }
  return part;
}

/** A note hit's name among the rows of its book. */
export const noteKey = (hit: NoteHit): string => `note:${hit.id}`;

/** The highlights whose note or name holds the search, under their own heading: what the user wrote is what they look for most. */
export function notePart(notes: readonly NoteHit[]): FindPart {
  if (notes.length === 0) return NO_PART;
  const part = partOf();
  part.rows.push({ kind: 'section', key: 'section:notes', section: 'notes', count: notes.length });
  for (const hit of notes) part.add(noteKey(hit), hit);
  return part;
}

/** The text found as typed: its count, then each page's head over its lines. A line's name is its place, which no other line has. */
export function textPart(textPages: readonly PageTextGroup[]): FindPart {
  const part = partOf();
  let count = 0;
  for (const group of textPages) {
    const lines = group.hits.filter((hit) => !hit.near);
    if (lines.length === 0) continue;
    count += lines.length;
    part.rows.push({ kind: 'page', key: `group:${group.page}`, page: group.page, count: lines.length });
    for (const hit of lines) part.add(hitKey(hit), hit);
  }
  if (count === 0) return NO_PART;
  return { rows: [{ kind: 'section', key: 'section:text', section: 'text', count }, ...part.rows], hits: part.hits, rowOf: part.rowOf.map((row) => row + 1) };
}

/** What holds only a word one letter off a typed one: such titles, then such lines by page, under one heading after everything found as typed. */
export function similarPart(headings: readonly HeadingHit[], textPages: readonly PageTextGroup[]): FindPart {
  const part = partOf();
  for (const hit of headings) if (hit.near) part.add(`similar:${hitKey(hit)}`, hit);
  for (const group of textPages) {
    const lines = group.hits.filter((hit) => hit.near);
    if (lines.length === 0) continue;
    part.rows.push({ kind: 'page', key: `similar:group:${group.page}`, page: group.page, count: lines.length });
    for (const hit of lines) part.add(`similar:${hitKey(hit)}`, hit);
  }
  if (part.hits.length === 0) return NO_PART;
  return { rows: [{ kind: 'section', key: 'section:similar', section: 'similar', count: part.hits.length }, ...part.rows], hits: part.hits, rowOf: part.rowOf.map((row) => row + 1) };
}

/**
 * The books that hold the search: each book as a result of its own, with its notes and its best few results under it;
 * `headed` by "Other books" under a book's own results.
 */
export function booksPart(books: readonly ShelfBookResult[], headed = true): FindPart {
  if (books.length === 0) return NO_PART;
  const part = partOf();
  if (headed) part.rows.push({ kind: 'section', key: 'section:books', section: 'books', count: books.length });
  for (const book of books) {
    part.add(`book:${book.sha256}`, { kind: 'book', sha256: book.sha256, title: book.title, count: book.count });
    for (const hit of book.notes) part.add(`book:${book.sha256}:${noteKey(hit)}`, hit, book.sha256);
    for (const hit of book.top) part.add(`book:${book.sha256}:${hitKey(hit)}`, hit, book.sha256);
  }
  return part;
}

export function joinParts(parts: readonly FindPart[]): FindList {
  const shown = parts.filter((part) => part.rows.length > 0);
  if (shown.length === 0) return NO_RESULTS;
  return { rows: shown.flatMap((part) => part.rows), hits: shown.flatMap((part) => part.hits), parts: shown };
}

/** One book's results as its list. */
export function findList(result: Pick<BookSearchResult, 'page' | 'statblocks' | 'contents' | 'headings' | 'textPages'>): FindList {
  return joinParts([headPart(result), textPart(result.textPages), similarPart(result.headings, result.textPages)]);
}

/** The row of the result at `at` among all results; `undefined` where there is none. */
export function rowOfHit(list: FindList, at: number): number | undefined {
  let [rows, hits] = [0, 0];
  for (const part of list.parts) {
    if (at < hits + part.hits.length) return (part.rowOf[at - hits] ?? 0) + rows;
    rows += part.rows.length;
    hits += part.hits.length;
  }
  return undefined;
}

/** The place among all results of the result in row `index`; `-1` for a row that is a head. */
export function hitOfRow(list: FindList, index: number): number {
  const row = list.rows[index];
  if (row?.kind !== 'hit') return -1;
  let [rows, hits] = [0, 0];
  for (const part of list.parts) {
    if (index < rows + part.rows.length) return row.at + hits;
    rows += part.rows.length;
    hits += part.hits.length;
  }
  return -1;
}

export interface LineCut {
  /** What stands before the first match, cut at a word to `lead` characters at most. */
  readonly lead: string;
  /** The first match and what follows it. */
  readonly rest: readonly SnippetPart[];
}

/**
 * A result's line (`parts`) for a row `lead` characters of which may stand before the match, so the match is in view
 * however narrow the list: what stands before it is cut at a word's start, the cut marked.
 */
export function cutLine(parts: readonly SnippetPart[], lead: number): LineCut {
  const first = parts.findIndex((part) => part.match);
  if (first <= 0) return { lead: '', rest: parts };
  const before = parts.slice(0, first).map((part) => part.text).join('');
  const rest = parts.slice(first);
  if (before.length <= lead) return { lead: before, rest };
  const tail = before.slice(before.length - lead);
  const word = tail.search(/\s\S/);
  return { lead: `…${word >= 0 && word < tail.length - 1 ? tail.slice(word + 1) : tail}`, rest };
}
