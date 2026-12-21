import { placeOfHit, type BookSearchResult, type SearchPlace } from './searchModel';
import { MIN_SEARCH_CHARS, parseSearchQuery } from './searchQuery';
import { fold, matchesAll } from './sideSearch';

export interface ThumbSearchMatches {
  readonly pages: readonly number[];
  readonly places: ReadonlyMap<number, SearchPlace>;
}

/**
 * Resolves which thumbnail pages match a sidebar search query: page-number matches synchronously (at any length),
 * plus every page matching the book's full-text, heading, and contents search once the query reaches `MIN_SEARCH_CHARS`.
 * Exact page jumps and label matches come first so typing a page number puts it at the top; text/heading/contents
 * matches follow in book order (exact matches before fuzzy near-only matches).
 */
export type ThumbSearchSource = Pick<BookSearchResult, 'page' | 'contents' | 'headings' | 'textPages'>;

export function matchThumbPages(
  labels: readonly string[],
  words: readonly string[],
  query: string,
  search: ThumbSearchSource,
): ThumbSearchMatches {
  if (words.length === 0) {
    return { pages: labels.map((_, page) => page), places: new Map() };
  }
  const seen = new Set<number>();
  const pages: number[] = [];
  const places = new Map<number, SearchPlace>();
  const add = (page: number, place?: SearchPlace): void => {
    if (page < 0 || page >= labels.length) return;
    if (place && !places.has(page)) places.set(page, place);
    if (seen.has(page)) return;
    seen.add(page);
    pages.push(page);
  };

  if (search.page) add(search.page.page, placeOfHit(search.page));
  for (let page = 0; page < labels.length; page++) {
    if (matchesAll([fold(labels[page] ?? '')], words)) add(page);
  }

  if (parseSearchQuery(query).charCount >= MIN_SEARCH_CHARS) {
    const exact: { readonly page: number; readonly place: SearchPlace }[] = [];
    const near: { readonly page: number; readonly place: SearchPlace }[] = [];
    for (const hit of search.contents) {
      (hit.near ? near : exact).push({ page: hit.page, place: hit.place });
    }
    for (const hit of search.headings) {
      (hit.near ? near : exact).push({ page: hit.page, place: hit.place });
    }
    for (const group of search.textPages) {
      const first = group.hits[0];
      if (!first) continue;
      (first.near ? near : exact).push({ page: group.page, place: first.place });
    }
    exact.sort((a, b) => a.page - b.page);
    near.sort((a, b) => a.page - b.page);
    for (const hit of exact) add(hit.page, hit.place);
    for (const hit of near) add(hit.page, hit.place);
  }

  return { pages, places };
}
