import { foldQuery } from './bookSearch';
import type { ContentsHit, HeadingHit, PageTextGroup, TitleMatchRank } from './searchModel';
import { proximityRank, searchPageText } from './searchPageText';
import { MIN_SEARCH_CHARS, rankTitle, type ParsedQuery } from './searchQuery';
import type { IndexedPage } from './searchSnippets';

export { PROXIMITY_CHARS, searchPageText } from './searchPageText';

/**
 * Pure search execution over indexed book pages: heading search with contents deduplication, and the
 * running-text search of every page (`searchPageText.ts`) put in order.
 */

/** Searches headings across `pages`, ranked like contents and deduplicated against `contentsHits` on `(page, foldedTitle)`. */
export function searchHeadings(pages: readonly (IndexedPage | null)[], query: ParsedQuery, contentsHits: readonly ContentsHit[]): HeadingHit[] {
  if (query.charCount < MIN_SEARCH_CHARS) return [];
  const inContents = new Set<string>();
  for (const entry of contentsHits) inContents.add(`${entry.page}\0${foldQuery(entry.title)}`);

  const ranked: { readonly hit: HeadingHit; readonly near: boolean; readonly rank: TitleMatchRank; readonly subRank: number; readonly page: number; readonly line: number }[] = [];
  for (const page of pages) {
    if (!page || page.headings.length === 0) continue;
    for (const heading of page.headings) {
      if (inContents.has(`${page.page}\0${heading.folded}`)) continue;
      const score = rankTitle(heading.folded, query);
      if (!score) continue;
      ranked.push({
        near: score.near === true,
        rank: score.rank,
        subRank: score.subRank,
        page: page.page,
        line: heading.line,
        hit: {
          kind: 'heading',
          title: heading.title,
          page: page.page,
          size: heading.size,
          rank: score.rank,
          ...(score.near ? { near: true } : {}),
          place: { page: page.page, top: heading.top, rects: heading.rects, line: heading.line, statblockId: null },
        },
      });
    }
  }
  ranked.sort((a, b) => Number(a.near) - Number(b.near) || a.rank - b.rank || a.subRank - b.subRank || a.page - b.page || a.line - b.line);
  return ranked.map((each) => each.hit);
}

export interface TextSearchOutput {
  readonly headings: readonly HeadingHit[];
  readonly textPages: readonly PageTextGroup[];
  readonly textCount: number;
}

/**
 * Sorts page groups: pages that hold the words as typed before pages that hold only words one letter off, the best
 * multi-word proximity first, then book order (always pure book order for a single word found as typed).
 */
export function sortPageGroups(groups: PageTextGroup[]): PageTextGroup[] {
  const near = (group: PageTextGroup): number => Number(group.hits[0]?.near === true);
  return groups.sort((a, b) => near(a) - near(b) || proximityRank(a.proximity) - proximityRank(b.proximity) || a.page - b.page);
}

/** Synchronous full search over `pages` (for tests and small books). */
export function searchIndexedPages(pages: readonly (IndexedPage | null)[], query: ParsedQuery, contentsHits: readonly ContentsHit[]): TextSearchOutput {
  const headings = searchHeadings(pages, query, contentsHits);
  const groups: PageTextGroup[] = [];
  let textCount = 0;
  for (const page of pages) {
    if (!page) continue;
    const group = searchPageText(page, query);
    if (group) {
      groups.push(group);
      textCount += group.count;
    }
  }
  return { headings, textPages: sortPageGroups(groups), textCount };
}
