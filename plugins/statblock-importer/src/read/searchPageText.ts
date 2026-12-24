import type { PageTextGroup, TextLineHit, TextProximity } from './searchModel';
import { isWholeWordMatch, MIN_SEARCH_CHARS, type ParsedQuery } from './searchQuery';
import { buildSnippet, lineIndexAt, lineRectsInRange, type FoldedSpan, type IndexedPage } from './searchSnippets';

/**
 * The search of one page's running text: at most one hit per line. A typed word is found wherever its letters stand,
 * at a word's start first. Several words are found as the phrase typed, then on one line, then within a passage, then
 * only on the same page. A word the book does not hold is found as the book's words one letter off it
 * (`query.alike`), each as a word of its own, and such a hit never stands before one of the words as typed.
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
  /** A word one letter off the term, not the term. */
  readonly near: boolean;
}

interface LineCandidate {
  readonly line: number;
  readonly endLine: number;
  readonly proximity: TextProximity;
  readonly wholeWord: boolean;
  readonly near: boolean;
  readonly spanWidth: number;
  readonly spans: readonly FoldedSpan[];
}

const PROXIMITY_ORDER: readonly TextProximity[] = ['phrase', 'same-line', 'near', 'scattered'];

export function proximityRank(proximity: TextProximity): number {
  return PROXIMITY_ORDER.indexOf(proximity);
}

/** Whether `next` is the better hit of a line: the words as typed before words one letter off, then the closer, the whole word, the shorter. */
function betterCandidate(next: LineCandidate, current: LineCandidate): boolean {
  if (next.near !== current.near) return current.near;
  const closer = proximityRank(next.proximity) - proximityRank(current.proximity);
  if (closer !== 0) return closer < 0;
  if (next.wholeWord !== current.wholeWord) return next.wholeWord;
  return next.spanWidth < current.spanWidth;
}

/** Every place `needle` stands on the page, up to `limit`; `near` needles count only as words of their own. */
function occurrencesOf(page: IndexedPage, needle: string, termIndex: number, near: boolean, limit: number, out: Occurrence[]): void {
  const text = page.folded.folded;
  for (let at = text.indexOf(needle); at >= 0 && out.length < limit; at = text.indexOf(needle, at + needle.length)) {
    const wholeWord = isWholeWordMatch(text, at, needle.length);
    if (near && !wholeWord) continue;
    out.push({ at, end: at + needle.length, line: lineIndexAt(page, at), wholeWord, termIndex, near });
  }
}

/** Where the term at `index` stands on the page: as typed, and as the words one letter off it. */
function termOccurrences(page: IndexedPage, query: ParsedQuery, index: number, limit: number): Occurrence[] {
  const out: Occurrence[] = [];
  occurrencesOf(page, query.terms[index]?.text ?? '', index, false, limit, out);
  for (const word of query.alike?.[index] ?? []) occurrencesOf(page, word, index, true, limit, out);
  return out;
}

function keep(byLine: Map<number, LineCandidate>, candidate: LineCandidate): void {
  const before = byLine.get(candidate.line);
  if (!before || betterCandidate(candidate, before)) byLine.set(candidate.line, candidate);
}

/** One needle's places as hits, one per line: a typed word, a quoted phrase, or several words as the phrase they make. */
function searchNeedle(page: IndexedPage, occurrences: readonly Occurrence[], proximity: TextProximity, byLine: Map<number, LineCandidate>): void {
  for (const each of occurrences) {
    keep(byLine, {
      line: each.line,
      endLine: lineIndexAt(page, Math.max(each.at, each.end - 1)),
      proximity,
      wholeWord: each.wholeWord,
      near: each.near,
      spanWidth: each.end - each.at,
      spans: [{ start: each.at, end: each.end }],
    });
  }
}

/** Several terms on one page: every stretch that holds them all within `PROXIMITY_CHARS`, one hit per line; else the page's one best place. */
function searchTerms(page: IndexedPage, query: ParsedQuery, byLine: Map<number, LineCandidate>): void {
  const termCount = query.terms.length;
  const perTerm: Occurrence[][] = [];
  for (let index = 0; index < termCount; index++) {
    const list = termOccurrences(page, query, index, MAX_TERM_OCCURRENCES);
    if (list.length === 0) return;
    perTerm.push(list);
  }
  const merged = perTerm.flat().sort((a, b) => a.at - b.at || a.end - b.end);
  const counts = new Int32Array(termCount);
  let covered = 0;
  let left = 0;
  const found = byLine.size;
  for (let right = 0; right < merged.length; right++) {
    const last = merged[right];
    if (!last) continue;
    if (++counts[last.termIndex]! === 1) covered++;
    while (covered === termCount && left <= right) {
      const first = merged[left];
      if (!first) break;
      const spanWidth = last.end - first.at;
      if (spanWidth <= PROXIMITY_CHARS) {
        const within = merged.slice(left, right + 1);
        keep(byLine, {
          line: first.line,
          endLine: last.line,
          proximity: first.line === last.line ? 'same-line' : 'near',
          wholeWord: within.every((each) => each.wholeWord),
          near: within.some((each) => each.near),
          spanWidth,
          spans: within.map((each) => ({ start: each.at, end: each.end })),
        });
      }
      if (--counts[first.termIndex]! === 0) covered--;
      left++;
    }
  }
  if (byLine.size > found) return;
  // Every term stands on the page, further apart than a passage: the place of the rarest, as typed where it is.
  let rarest = perTerm[0] ?? [];
  for (const list of perTerm) if (list.length < rarest.length) rarest = list;
  const anchor = rarest.find((each) => each.wholeWord && !each.near) ?? rarest[0];
  if (anchor) searchNeedle(page, [anchor], 'scattered', byLine);
  const placed = anchor && byLine.get(anchor.line);
  if (placed && perTerm.some((list) => list.every((each) => each.near))) byLine.set(placed.line, { ...placed, near: true });
}

/** The page's hits, one per line, the best first: the words as typed before words one letter off, then the closer, whole words, the line. */
function candidatesOf(page: IndexedPage, query: ParsedQuery): LineCandidate[] {
  if (query.charCount < MIN_SEARCH_CHARS || !page.folded.folded) return [];
  const byLine = new Map<number, LineCandidate>();
  if (query.terms.length === 1) searchNeedle(page, termOccurrences(page, query, 0, Infinity), 'same-line', byLine);
  else {
    const phrase: Occurrence[] = [];
    occurrencesOf(page, query.folded, 0, false, Infinity, phrase);
    searchNeedle(page, phrase, 'phrase', byLine);
    searchTerms(page, query, byLine);
  }
  return [...byLine.values()].sort((a, b) => Number(a.near) - Number(b.near) || proximityRank(a.proximity) - proximityRank(b.proximity) || Number(b.wholeWord) - Number(a.wholeWord) || a.line - b.line);
}

/** How a page answers a search, without its lines made ready to show: how many lines hold it, and how well the best does. */
export interface PageScan {
  readonly page: number;
  readonly count: number;
  readonly proximity: TextProximity;
  /** Its best line holds only a word one letter off. */
  readonly near: boolean;
}

/** Counts a page's hits and rates its best, for a search that shows only a few lines of a book: `null` where none. */
export function scanPageText(page: IndexedPage, query: ParsedQuery): PageScan | null {
  const candidates = candidatesOf(page, query);
  const best = candidates[0];
  return best ? { page: page.page, count: candidates.length, proximity: best.proximity, near: best.near } : null;
}

/** Searches one indexed page's running text and returns its grouped matches, or `null` when none match. */
export function searchPageText(page: IndexedPage, query: ParsedQuery): PageTextGroup | null {
  const candidates = candidatesOf(page, query);
  if (candidates.length === 0) return null;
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
      ...(candidate.near ? { near: true } : {}),
      snippet,
      parts,
      place: { page: page.page, top: rects[0]?.[1] ?? null, rects, line: candidate.line, statblockId: null },
    };
  });
  return { page: page.page, count: hits.length, proximity: hits[0]?.proximity ?? 'scattered', hits };
}
