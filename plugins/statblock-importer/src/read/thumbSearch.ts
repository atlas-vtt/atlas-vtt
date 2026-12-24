import type { Rect } from '../geometry/rect';
import { placeOfHit, type BookSearchResult, type SearchPlace } from './searchModel';
import { MIN_SEARCH_CHARS, parseSearchQuery } from './searchQuery';
import { fold, matchesAll } from './sideSearch';
import { markHitOf, type FindMarkHit } from '../ui/read/find/foundMark';

export interface ThumbPageMatch {
  readonly place: SearchPlace;
  readonly markHit: FindMarkHit | null;
  readonly rects: readonly Rect[];
}

export interface ThumbSearchMatches {
  readonly pages: readonly number[];
  readonly matches: ReadonlyMap<number, ThumbPageMatch>;
}

export type ThumbSearchSource = Pick<BookSearchResult, 'page' | 'contents' | 'headings' | 'textPages'>;

interface MutableMatch {
  place: SearchPlace;
  markHit: FindMarkHit | null;
  readonly rects: Rect[];
  readonly rectKeys: Set<string>;
}

/**
 * Resolves which thumbnail pages match a sidebar search query: page-number matches synchronously (at any length),
 * plus every page matching the book's full-text, heading, and contents search once the query reaches `MIN_SEARCH_CHARS`.
 * Exact page jumps and label matches come first so typing a page number puts it at the top; text/heading/contents
 * matches follow in book order (exact matches before fuzzy near-only matches), each carrying its hit boxes for
 * thumbnail highlighting and the first-match target for highlighting on the reader page when clicked.
 */
export function matchThumbPages(
  labels: readonly string[],
  words: readonly string[],
  query: string,
  search: ThumbSearchSource,
): ThumbSearchMatches {
  if (words.length === 0) {
    return { pages: labels.map((_, page) => page), matches: new Map() };
  }
  const seen = new Set<number>();
  const pages: number[] = [];
  const built = new Map<number, MutableMatch>();
  const add = (page: number, place?: SearchPlace, markHit: FindMarkHit | null = null, rects: readonly Rect[] = []): void => {
    if (page < 0 || page >= labels.length) return;
    if (place) {
      let entry = built.get(page);
      if (!entry) {
        entry = { place, markHit, rects: [], rectKeys: new Set() };
        built.set(page, entry);
      } else if ((!entry.markHit || !(entry.markHit.rects && entry.markHit.rects.length > 0)) && markHit?.rects && markHit.rects.length > 0) {
        // Prefer a hit carrying exact line boxes so clicking the thumbnail sets the matched line apart on the reader page.
        entry.place = place;
        entry.markHit = markHit;
      }
      for (const rect of rects) {
        const key = rect.join(',');
        if (!entry.rectKeys.has(key)) {
          entry.rectKeys.add(key);
          entry.rects.push(rect);
        }
      }
    }
    if (seen.has(page)) return;
    seen.add(page);
    pages.push(page);
  };

  if (search.page) add(search.page.page, placeOfHit(search.page));
  for (let page = 0; page < labels.length; page++) {
    if (matchesAll([fold(labels[page] ?? '')], words)) add(page);
  }

  if (parseSearchQuery(query).charCount >= MIN_SEARCH_CHARS) {
    const exact: { readonly page: number; readonly place: SearchPlace; readonly markHit: FindMarkHit | null; readonly rects: readonly Rect[] }[] = [];
    const near: { readonly page: number; readonly place: SearchPlace; readonly markHit: FindMarkHit | null; readonly rects: readonly Rect[] }[] = [];
    for (const hit of search.contents) {
      (hit.near ? near : exact).push({ page: hit.page, place: hit.place, markHit: markHitOf(hit), rects: [] });
    }
    for (const hit of search.headings) {
      (hit.near ? near : exact).push({ page: hit.page, place: hit.place, markHit: markHitOf(hit), rects: hit.place.rects });
    }
    for (const group of search.textPages) {
      const first = group.hits[0];
      if (!first) continue;
      const rects = group.hits.flatMap((hit) => hit.place.rects);
      (first.near ? near : exact).push({ page: group.page, place: first.place, markHit: markHitOf(first), rects });
    }
    exact.sort((a, b) => a.page - b.page);
    near.sort((a, b) => a.page - b.page);
    for (const hit of exact) add(hit.page, hit.place, hit.markHit, hit.rects);
    for (const hit of near) add(hit.page, hit.place, hit.markHit, hit.rects);
  }

  const matches = new Map<number, ThumbPageMatch>();
  for (const [page, entry] of built) {
    matches.set(page, { place: entry.place, markHit: entry.markHit, rects: entry.rects });
  }
  return { pages, matches };
}
