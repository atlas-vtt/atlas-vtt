import { foldQuery } from './bookSearch';
import type { ContentsHit, HeadingHit, PageTextGroup, TextLineHit, TextProximity, TitleMatchRank } from './searchModel';
import { isWholeWordMatch, MIN_SEARCH_CHARS, rankTitleMatch, type ParsedQuery } from './searchQuery';
import { buildSnippet, lineIndexAt, lineRectsInRange, type FoldedSpan, type IndexedPage } from './searchSnippets';

/**
 * Pure search execution over indexed book pages: heading search with contents deduplication,
 * and running-text search with per-line deduplication, whole-word priority, and multi-word
 * proximity windows.
 */

/** Maximum distance in folded characters for multi-word terms to count as near each other. */
export const PROXIMITY_CHARS = 160;
/** Cap on scanned occurrences per term per page to bound worst-case sliding-window cost on stopwords. */
const MAX_TERM_OCCURRENCES = 250;

interface Occurrence {
  readonly at: number;
  readonly end: number;
  readonly line: number;
  readonly wholeWord: boolean;
  readonly termIndex: number;
}

interface LineCandidate {
  readonly line: number;
  readonly endLine: number;
  readonly proximity: TextProximity;
  readonly wholeWord: boolean;
  readonly spanWidth: number;
  readonly spans: readonly FoldedSpan[];
}

function proximityRank(proximity: TextProximity): number {
  return proximity === 'same-line' ? 0 : proximity === 'near' ? 1 : 2;
}

function betterCandidate(next: LineCandidate, current: LineCandidate): boolean {
  const pr = proximityRank(next.proximity) - proximityRank(current.proximity);
  if (pr !== 0) return pr < 0;
  if (next.wholeWord !== current.wholeWord) return next.wholeWord;
  return next.spanWidth < current.spanWidth;
}

/** Collects every occurrence of `needle` on `page`, up to `limit`. */
function findTermOccurrences(page: IndexedPage, needle: string, termIndex: number, limit: number): Occurrence[] {
  const text = page.folded.folded;
  const out: Occurrence[] = [];
  let at = text.indexOf(needle);
  while (at >= 0 && out.length < limit) {
    out.push({
      at,
      end: at + needle.length,
      line: lineIndexAt(page, at),
      wholeWord: isWholeWordMatch(text, at, needle.length),
      termIndex,
    });
    at = text.indexOf(needle, at + needle.length);
  }
  return out;
}

/** Single-term or single-phrase search on one page: at most one hit per line, whole-word matches first. */
function searchSingleTermPage(page: IndexedPage, term: string): LineCandidate[] {
  const text = page.folded.folded;
  let at = text.indexOf(term);
  if (at < 0) return [];
  const byLine = new Map<number, LineCandidate>();
  while (at >= 0) {
    const end = at + term.length;
    const line = lineIndexAt(page, at);
    const endLine = lineIndexAt(page, Math.max(at, end - 1));
    const wholeWord = isWholeWordMatch(text, at, term.length);
    const candidate: LineCandidate = {
      line,
      endLine,
      proximity: 'same-line',
      wholeWord,
      spanWidth: term.length,
      spans: [{ start: at, end }],
    };
    const prev = byLine.get(line);
    if (!prev || betterCandidate(candidate, prev)) byLine.set(line, candidate);
    at = text.indexOf(term, end);
  }
  return [...byLine.values()];
}

/** Multi-term search on one page: same-line > near (<= PROXIMITY_CHARS) > scattered fallback, one hit per line. */
function searchMultiTermPage(page: IndexedPage, query: ParsedQuery): LineCandidate[] {
  const text = page.folded.folded;
  const termCount = query.terms.length;
  // Quick reject: skip the page if any term is missing.
  for (const term of query.terms) {
    if (!text.includes(term.text)) return [];
  }

  const perTerm: Occurrence[][] = [];
  for (let i = 0; i < termCount; i++) {
    const list = findTermOccurrences(page, query.terms[i]?.text ?? '', i, MAX_TERM_OCCURRENCES);
    if (list.length === 0) return [];
    perTerm.push(list);
  }

  const merged = perTerm.flat().sort((a, b) => a.at - b.at || a.end - b.end);
  const counts = new Int32Array(termCount);
  let covered = 0;
  let left = 0;
  const byLine = new Map<number, LineCandidate>();

  for (let right = 0; right < merged.length; right++) {
    const rightOcc = merged[right];
    if (!rightOcc) continue;
    const nextCount = (counts[rightOcc.termIndex] ?? 0) + 1;
    counts[rightOcc.termIndex] = nextCount;
    if (nextCount === 1) covered++;

    while (covered === termCount && left <= right) {
      const leftOcc = merged[left];
      if (!leftOcc) break;
      const spanWidth = rightOcc.end - leftOcc.at;
      if (spanWidth <= PROXIMITY_CHARS) {
        const proximity: TextProximity = leftOcc.line === rightOcc.line ? 'same-line' : 'near';
        const prev = byLine.get(leftOcc.line);
        const canBeat = !prev
          || proximityRank(proximity) < proximityRank(prev.proximity)
          || (proximity === prev.proximity && (!prev.wholeWord || spanWidth < prev.spanWidth));
        if (canBeat) {
          let wholeWord = true;
          const spans: FoldedSpan[] = [];
          for (let k = left; k <= right; k++) {
            const item = merged[k];
            if (!item) continue;
            if (!item.wholeWord) wholeWord = false;
            spans.push({ start: item.at, end: item.end });
          }
          const candidate: LineCandidate = {
            line: leftOcc.line,
            endLine: rightOcc.line,
            proximity,
            wholeWord,
            spanWidth,
            spans,
          };
          if (!prev || betterCandidate(candidate, prev)) byLine.set(leftOcc.line, candidate);
        }
      }
      const leftCount = (counts[leftOcc.termIndex] ?? 1) - 1;
      counts[leftOcc.termIndex] = leftCount;
      if (leftCount === 0) covered--;
      left++;
    }
  }

  if (byLine.size > 0) return [...byLine.values()];

  // All terms exist on the page, but farther apart than `PROXIMITY_CHARS`: pick the best anchor from the rarest term.
  let rarest = perTerm[0] ?? [];
  for (const list of perTerm) if (list.length < rarest.length) rarest = list;
  const anchor = rarest.find((occ) => occ.wholeWord) ?? rarest[0];
  if (!anchor) return [];
  return [{
    line: anchor.line,
    endLine: anchor.line,
    proximity: 'scattered',
    wholeWord: anchor.wholeWord,
    spanWidth: anchor.end - anchor.at,
    spans: [{ start: anchor.at, end: anchor.end }],
  }];
}

/** Searches one indexed page's running text and returns its grouped matches, or `null` when none match. */
export function searchPageText(page: IndexedPage, query: ParsedQuery): PageTextGroup | null {
  if (query.charCount < MIN_SEARCH_CHARS || !page.folded.folded) return null;
  const candidates = query.terms.length === 1
    ? searchSingleTermPage(page, query.terms[0]?.text ?? '')
    : searchMultiTermPage(page, query);
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => proximityRank(a.proximity) - proximityRank(b.proximity) || (a.wholeWord === b.wholeWord ? 0 : a.wholeWord ? -1 : 1) || a.line - b.line);
  const hits: TextLineHit[] = candidates.map((candidate, index) => {
    const { snippet, parts } = buildSnippet(page.folded, candidate.spans);
    const rects = lineRectsInRange(page.rects, candidate.line, candidate.endLine);
    return {
      kind: 'text',
      page: page.page,
      index,
      line: candidate.line,
      wholeWord: candidate.wholeWord,
      proximity: candidate.proximity,
      snippet,
      parts,
      place: { page: page.page, top: rects[0]?.[1] ?? null, rects, line: candidate.line, statblockId: null },
    };
  });

  return {
    page: page.page,
    count: hits.length,
    proximity: hits[0]?.proximity ?? 'scattered',
    hits,
  };
}

/** Searches headings across `pages`, ranked like contents and deduplicated against `contentsHits` on `(page, foldedTitle)`. */
export function searchHeadings(pages: readonly (IndexedPage | null)[], query: ParsedQuery, contentsHits: readonly ContentsHit[]): HeadingHit[] {
  if (query.charCount < MIN_SEARCH_CHARS) return [];
  const inContents = new Set<string>();
  for (const entry of contentsHits) inContents.add(`${entry.page}\0${foldQuery(entry.title)}`);

  const ranked: { readonly hit: HeadingHit; readonly rank: TitleMatchRank; readonly subRank: number; readonly page: number; readonly line: number }[] = [];
  for (const page of pages) {
    if (!page || page.headings.length === 0) continue;
    for (const heading of page.headings) {
      if (inContents.has(`${page.page}\0${heading.folded}`)) continue;
      const score = rankTitleMatch(heading.folded, query);
      if (!score) continue;
      ranked.push({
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
          place: { page: page.page, top: heading.top, rects: heading.rects, line: heading.line, statblockId: null },
        },
      });
    }
  }
  ranked.sort((a, b) => a.rank - b.rank || a.subRank - b.subRank || a.page - b.page || a.line - b.line);
  return ranked.map((each) => each.hit);
}

export interface TextSearchOutput {
  readonly headings: readonly HeadingHit[];
  readonly textPages: readonly PageTextGroup[];
  readonly textCount: number;
}

/** Sorts page groups: best multi-word proximity first, then book order (always pure book order for single-term queries). */
export function sortPageGroups(groups: PageTextGroup[]): PageTextGroup[] {
  return groups.sort((a, b) => proximityRank(a.proximity) - proximityRank(b.proximity) || a.page - b.page);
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
