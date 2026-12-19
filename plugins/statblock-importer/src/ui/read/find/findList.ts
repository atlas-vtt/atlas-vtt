import type { BookSearchHit, BookSearchResult, ContentsHit, HeadingHit, PageTextGroup, SnippetPart, TextLineHit } from '../../../read/searchModel';

/**
 * The search's results as the rows of one list: what leads, under which heading, and where each result stands. The
 * text's rows are made apart from the rows over them and kept while the text found stays the same, so a key typed
 * over a list of thousands of lines makes the few rows over them anew and no more.
 */

export type FindSection = 'statblocks' | 'titles' | 'text';

export type FindRow =
  | { readonly kind: 'section'; readonly key: string; readonly section: FindSection; readonly count: number }
  | { readonly kind: 'page'; readonly key: string; readonly page: number; readonly count: number }
  /** `at` counts within the row's part: the results over the text, or the text's lines. */
  | { readonly kind: 'hit'; readonly key: string; readonly hit: BookSearchHit; readonly at: number };

/** A part of the list: its rows, its results in the order they are walked, and each result's row. */
export interface FindPart {
  readonly rows: readonly FindRow[];
  readonly hits: readonly BookSearchHit[];
  readonly rowOf: readonly number[];
}

export interface FindList {
  /** The page a number names, statblocks and titles; then the text by page. */
  readonly rows: readonly FindRow[];
  readonly hits: readonly BookSearchHit[];
  readonly head: FindPart;
  readonly text: FindPart;
}

const NO_PART: FindPart = { rows: [], hits: [], rowOf: [] };
export const NO_RESULTS: FindList = { rows: [], hits: [], head: NO_PART, text: NO_PART };

function partOf(): { rows: FindRow[]; hits: BookSearchHit[]; rowOf: number[]; add: (key: string, hit: BookSearchHit) => void } {
  const rows: FindRow[] = [];
  const hits: BookSearchHit[] = [];
  const rowOf: number[] = [];
  return {
    rows, hits, rowOf,
    add: (key, hit) => {
      rowOf.push(rows.length);
      rows.push({ kind: 'hit', key, hit, at: hits.length });
      hits.push(hit);
    },
  };
}

/** Contents entries and page headings as one list of titles, the closest match first; of two as close, the outline's leads. */
export function titlesOf(contents: readonly ContentsHit[], headings: readonly HeadingHit[]): (ContentsHit | HeadingHit)[] {
  return [...contents, ...headings].sort((a, b) => a.rank - b.rank);
}

/** The rows over the text: the page a number names, the statblocks and the titles, each named so it is kept as rows come in. */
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
  const titles = titlesOf(result.contents, result.headings);
  if (titles.length > 0) {
    part.rows.push({ kind: 'section', key: 'section:titles', section: 'titles', count: titles.length });
    for (const hit of titles) add(`${hit.kind}:${hit.page}:${hit.place.top ?? ''}:${hit.title}`, hit);
  }
  return part;
}

/** The text's rows: its count, then each page's head over its lines. A line's name is its place, which no other line has. */
export function textPart(textPages: readonly PageTextGroup[], textCount: number): FindPart {
  if (textPages.length === 0) return NO_PART;
  const part = partOf();
  part.rows.push({ kind: 'section', key: 'section:text', section: 'text', count: textCount });
  for (const group of textPages) {
    part.rows.push({ kind: 'page', key: `group:${group.page}`, page: group.page, count: group.count });
    for (const hit of group.hits) part.add(`text:${hit.page}:${hit.line}`, hit);
  }
  return part;
}

export function joinParts(head: FindPart, text: FindPart): FindList {
  if (head.rows.length === 0 && text.rows.length === 0) return NO_RESULTS;
  return { rows: head.rows.concat(text.rows), hits: head.hits.concat(text.hits), head, text };
}

export function findList(result: Pick<BookSearchResult, 'page' | 'statblocks' | 'contents' | 'headings' | 'textPages' | 'textCount'>): FindList {
  return joinParts(headPart(result), textPart(result.textPages, result.textCount));
}

/** The row of the result at `at` among all results; `undefined` where there is none. */
export function rowOfHit(list: FindList, at: number): number | undefined {
  const over = list.head.hits.length;
  if (at < over) return list.head.rowOf[at];
  const row = list.text.rowOf[at - over];
  return row === undefined ? undefined : row + list.head.rows.length;
}

/** The place among all results of the result in row `index`; `-1` for a row that is a head. */
export function hitOfRow(list: FindList, index: number): number {
  const row = list.rows[index];
  if (row?.kind !== 'hit') return -1;
  return index < list.head.rows.length ? row.at : row.at + list.head.hits.length;
}

export interface LineCut {
  /** What stands before the first match, cut at a word to `lead` characters at most. */
  readonly lead: string;
  /** The first match and what follows it. */
  readonly rest: readonly SnippetPart[];
}

/**
 * A text result's line for a row `lead` characters of which may stand before the match, so the match is in view
 * however narrow the list: what the engine gives before it is cut at a word's start, the cut marked.
 */
export function cutLine(hit: TextLineHit, lead: number): LineCut {
  const first = hit.parts.findIndex((part) => part.match);
  if (first <= 0) return { lead: '', rest: hit.parts };
  const before = hit.parts.slice(0, first).map((part) => part.text).join('');
  const rest = hit.parts.slice(first);
  if (before.length <= lead) return { lead: before, rest };
  const tail = before.slice(before.length - lead);
  const word = tail.search(/\s\S/);
  return { lead: `…${word >= 0 && word < tail.length - 1 ? tail.slice(word + 1) : tail}`, rest };
}
