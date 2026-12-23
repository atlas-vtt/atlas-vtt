import type { Rect } from '../geometry/rect';
import type { PageHit, Snippet, StatblockHit } from './bookSearch';

/**
 * Structured result model for book search.
 *
 * Results are grouped by kind so a UI can lay out sections in priority order:
 * typed page jump, statblocks (in builds that extract), matching contents (PDF outline),
 * detected page headings, and running-text matches grouped by page.
 * Every selectable result carries or resolves to a `SearchPlace` in page points so clicking it
 * turns to the page, scrolls to its vertical position, and flashes or marks it on the page.
 */

/** One contiguous piece of a text snippet, flagged when it matched a query term. */
export interface SnippetPart {
  readonly text: string;
  readonly match: boolean;
}

/** Where a search hit sits on its page (page points, origin top-left). */
export interface SearchPlace {
  /** Zero-based page index. */
  readonly page: number;
  /** Vertical scroll position in page points; `null` for the top of the page. */
  readonly top: number | null;
  /** Line boxes in page points to flash and mark on the page; empty where no box applies. */
  readonly rects: readonly Rect[];
  /** Zero-based line index within the indexed page; `null` when not tied to a line. */
  readonly line: number | null;
  /** Statblock id to reveal in Extract mode; `null` for non-statblock hits. */
  readonly statblockId: string | null;
}

/**
 * How closely a title matched the query:
 * 0 = title starts with query,
 * 1 = a word in the title starts with query,
 * 2 = title holds query inside a word,
 * 3 = multi-word query where every term starts a word in the title,
 * 4 = multi-word query where all terms appear in the title.
 */
export type TitleMatchRank = 0 | 1 | 2 | 3 | 4;

/** A PDF outline (table of contents) entry whose title matched the query. */
export interface ContentsHit {
  readonly kind: 'contents';
  readonly title: string;
  /** Zero-based page index. */
  readonly page: number;
  /** Nesting depth in the PDF outline, 0 for top-level entries. */
  readonly depth: number;
  /** Vertical destination on the page in page points; `null` for the top of the page. */
  readonly top: number | null;
  readonly rank: TitleMatchRank;
  /** The title holds a word one letter off a typed one, not the typed one. */
  readonly near?: boolean;
  readonly place: SearchPlace;
}

/** A heading detected from page typography that matched the query. */
export interface HeadingHit {
  readonly kind: 'heading';
  readonly title: string;
  /** Zero-based page index. */
  readonly page: number;
  /** Font size of the heading in points. */
  readonly size: number;
  readonly rank: TitleMatchRank;
  /** The title holds a word one letter off a typed one, not the typed one. */
  readonly near?: boolean;
  readonly place: SearchPlace;
}

/**
 * How closely several typed words stand on the page for a text hit: as the phrase typed, on one line, within a
 * passage, or only on the same page. One word, or a quoted phrase, is `'same-line'`.
 */
export type TextProximity = 'phrase' | 'same-line' | 'near' | 'scattered';

/** One matched line in a page's running text (at most one hit per line of the page). */
export interface TextLineHit {
  readonly kind: 'text';
  /** Zero-based page index. */
  readonly page: number;
  /** Zero-based index of this hit among the page's text hits. */
  readonly index: number;
  /** Zero-based line index within the indexed page. */
  readonly line: number;
  /** True when the matched term(s) sat on whole-word boundaries. */
  readonly wholeWord: boolean;
  /** Proximity tier for multi-word queries (`'same-line'` for single-term or phrase queries). */
  readonly proximity: TextProximity;
  /** What stands here is a word one letter off a typed one, not the typed one; the snippet marks what was found. */
  readonly near?: boolean;
  /** Snippet around the match (`before`, `match`, `after`). */
  readonly snippet: Snippet;
  /** Ordered snippet segments with every matched term flagged for highlighting. */
  readonly parts: readonly SnippetPart[];
  readonly place: SearchPlace;
}

/** All running-text matches on one page, deduplicated to one hit per line. */
export interface PageTextGroup {
  /** Zero-based page index. */
  readonly page: number;
  /** Number of matched lines on this page (`hits.length`). */
  readonly count: number;
  /** Best proximity tier on this page, used to rank multi-word queries. */
  readonly proximity: TextProximity;
  /** Matched lines on this page: best proximity first, whole-word before in-word, then line order. */
  readonly hits: readonly TextLineHit[];
}

/** Flat union of every selectable result item. */
export type BookSearchHit = PageHit | StatblockHit | ContentsHit | HeadingHit | TextLineHit;

/** Lifecycle state of a book's background text index. */
export type IndexPhase = 'idle' | 'loading' | 'indexing' | 'ready' | 'scanned' | 'restricted';

/** Progress of the book's text index, so the UI can show indexing completion. */
export interface IndexProgress {
  readonly phase: IndexPhase;
  /** Pages indexed so far (`0` to `total`). */
  readonly indexed: number;
  /** Total pages in the book. */
  readonly total: number;
  /** Fraction indexed in `[0, 1]` (`1` when `ready`, `scanned`, or `restricted`). */
  readonly share: number;
}

/** Status of the current query's search. */
export type SearchPhase = 'idle' | 'searching' | 'indexing' | 'done' | 'scanned' | 'restricted';

/**
 * Complete structured search result returned by `useBookSearch`.
 *
 * Once `index.phase === 'ready'`, a query delivers its complete result in one update after the typing
 * pause (page, statblock, and contents hits appear immediately). While `index.phase === 'indexing'`,
 * `headings` and `textPages` grow as newly indexed pages arrive and `index.share` advances to 1.
 */
export interface BookSearchResult {
  /** Raw query string these results answer. */
  readonly query: string;
  /** The page named by a typed page number ("12", "p. 12", "page 12"), or `null`. */
  readonly page: PageHit | null;
  /** Matching statblocks (only populated in builds that extract). */
  readonly statblocks: readonly StatblockHit[];
  /** Matching PDF outline entries, ranked starts-with > word-start > contains, then outline order. */
  readonly contents: readonly ContentsHit[];
  /** Matching detected headings, same ranking, excluding `(page, title)` pairs already in `contents`. */
  readonly headings: readonly HeadingHit[];
  /** Running-text matches grouped by page (uncapped). */
  readonly textPages: readonly PageTextGroup[];
  /** Total number of matched lines across all `textPages`. */
  readonly textCount: number;
  /** The book's words one letter off a typed one that were looked for in its place; none where every typed word is in the book. */
  readonly alike: readonly string[];
  /** Current state and completion share of the book's text index. */
  readonly index: IndexProgress;
  /** Current state of this query's search. */
  readonly status: SearchPhase;
  /**
   * Flat selectable list in display order (page, statblocks, contents, headings, then text hits by page)
   * for keyboard navigation and today's list view.
   */
  readonly flat: readonly BookSearchHit[];
}

/** Resolves any search hit into a `SearchPlace` suitable for `Reader.go` or `PagesContext.dispatch`. */
export function placeOfHit(hit: BookSearchHit): SearchPlace {
  if (hit.kind === 'page') return { page: hit.page, top: null, rects: [], line: null, statblockId: null };
  if (hit.kind === 'statblock') return { page: hit.page, top: null, rects: [], line: null, statblockId: hit.id };
  return hit.place;
}

/** Flattens a structured result's sections into display order for keyboard navigation and flat lists. */
export function flattenSearchHits(
  page: PageHit | null,
  statblocks: readonly StatblockHit[],
  contents: readonly ContentsHit[],
  headings: readonly HeadingHit[],
  textPages: readonly PageTextGroup[],
): BookSearchHit[] {
  const flat: BookSearchHit[] = [];
  if (page) flat.push(page);
  flat.push(...statblocks, ...contents, ...headings);
  for (const group of textPages) flat.push(...group.hits);
  return flat;
}
