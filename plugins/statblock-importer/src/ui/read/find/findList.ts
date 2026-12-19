import type { BookSearchHit, BookSearchResult, ContentsHit, HeadingHit, SnippetPart, TextLineHit } from '../../../read/searchModel';

/** The search's results as the rows of one list: what leads, under which heading, and where each result stands. */

export type FindSection = 'statblocks' | 'titles' | 'text';

export type FindRow =
  | { readonly kind: 'section'; readonly key: string; readonly section: FindSection; readonly count: number }
  | { readonly kind: 'page'; readonly key: string; readonly page: number; readonly count: number }
  | { readonly kind: 'hit'; readonly key: string; readonly hit: BookSearchHit; readonly at: number };

export interface FindList {
  readonly rows: readonly FindRow[];
  /** Every result in the order it is walked: the page a number names, statblocks, titles by how well they match, text by page. */
  readonly hits: readonly BookSearchHit[];
  /** Each result's row, by its place in `hits`. */
  readonly rowOf: readonly number[];
}

export const NO_RESULTS: FindList = { rows: [], hits: [], rowOf: [] };

/** A stable name for a result, the same while the index grows around it, so its row is kept as rows come in. */
function hitKey(hit: BookSearchHit): string {
  if (hit.kind === 'page') return `page:${hit.page}`;
  if (hit.kind === 'statblock') return `statblock:${hit.id}`;
  if (hit.kind === 'text') return `text:${hit.page}:${hit.line}`;
  return `${hit.kind}:${hit.page}:${hit.place.top ?? ''}:${hit.title}`;
}

/** Contents entries and page headings as one list of titles, the closest match first; of two as close, the outline's leads. */
export function titlesOf(contents: readonly ContentsHit[], headings: readonly HeadingHit[]): (ContentsHit | HeadingHit)[] {
  return [...contents, ...headings].sort((a, b) => a.rank - b.rank);
}

export function findList(result: Pick<BookSearchResult, 'page' | 'statblocks' | 'contents' | 'headings' | 'textPages' | 'textCount'>): FindList {
  const rows: FindRow[] = [];
  const hits: BookSearchHit[] = [];
  const rowOf: number[] = [];
  const seen = new Set<string>();
  const add = (hit: BookSearchHit): void => {
    let key = hitKey(hit);
    while (seen.has(key)) key += '+';
    seen.add(key);
    rowOf.push(rows.length);
    rows.push({ kind: 'hit', key, hit, at: hits.length });
    hits.push(hit);
  };
  const section = (name: FindSection, count: number): void => void rows.push({ kind: 'section', key: `section:${name}`, section: name, count });

  if (result.page) add(result.page);
  if (result.statblocks.length > 0) {
    section('statblocks', result.statblocks.length);
    result.statblocks.forEach(add);
  }
  const titles = titlesOf(result.contents, result.headings);
  if (titles.length > 0) {
    section('titles', titles.length);
    titles.forEach(add);
  }
  if (result.textPages.length > 0) {
    section('text', result.textCount);
    for (const group of result.textPages) {
      rows.push({ kind: 'page', key: `group:${group.page}`, page: group.page, count: group.count });
      group.hits.forEach(add);
    }
  }
  return { rows, hits, rowOf };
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
