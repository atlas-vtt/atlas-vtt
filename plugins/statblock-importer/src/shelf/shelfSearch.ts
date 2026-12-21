import { searchHeadings, searchPageText } from '../read/searchEngine';
import type { NoteHit } from '../read/noteHits';
import type { HeadingHit, PageTextGroup, TextLineHit } from '../read/searchModel';
import { proximityRank, type PageScan } from '../read/searchPageText';
import { resolveAlike, type ParsedQuery } from '../read/searchQuery';
import { isContentsLine } from '../read/snippetClean';
import { runSlicedSearch, SEARCH_SLICE_MS, yieldMainThread } from '../read/slicedSearch';
import { fastScanPageText } from './fastScan';
import type { ShelfHeld } from './shelfTypes';

/**
 * One book's answer to a search of all books: how much it holds, and its best few results, the only ones made ready
 * to show. A word found on thousands of lines of twenty books is counted in each and shown as a handful per book; the
 * whole list of a book is that book's own search.
 */

/** Results shown under a book's name, at most, and how many of them may be titles. */
export const TOP_RESULTS = 5;
const TOP_TITLES = 2;

export interface ShelfBookResult {
  readonly sha256: string;
  readonly title: string;
  /** Titles and lines of the book that hold the search, all of them. */
  readonly count: number;
  /** What leads the books: a title that begins with the search, then anything found as typed, then words one letter off alone. */
  readonly tier: 0 | 1 | 2;
  /** The best results, titles first. */
  readonly top: readonly (HeadingHit | TextLineHit)[];
  /** The best results as an index lists them (the library's search on Atlas's Books tab): titles first, then a line a page. */
  readonly byPage: readonly (HeadingHit | TextLineHit)[];
  /** How many lines hold the search on each page a line of `byPage` is on, besides its titles. */
  readonly pageLines: ReadonlyMap<number, number>;
  /** How many of `count` the titles of `byPage` and the pages of its lines hold: the rest is what showing all adds. */
  readonly shown: number;
  /** The book's words one letter off a typed one that were looked for in its place. */
  readonly alike: readonly string[];
  /** The highlights whose note or name holds the search (`withNoteHits`), which lead the book's results. */
  readonly notes: readonly NoteHit[];
  /** True when the book's PDF file is missing from the vault. */
  readonly missing?: boolean;
}

const NO_NOTES: readonly NoteHit[] = [];
const SLICE_CHECK_EVERY = 8;

/** The time one stretch of searching takes before the thread is given back, kept over the books of one search. */
export class Slices {
  private began = performance.now();
  private checks = 0;

  constructor(private readonly signal: AbortSignal, private readonly sliceMs = SEARCH_SLICE_MS) {}

  get aborted(): boolean {
    return this.signal.aborted;
  }

  /** Whether the slice budget has elapsed, sampled every few pages to avoid per-page clock and Promise overhead. */
  due(): boolean {
    if (++this.checks < SLICE_CHECK_EVERY) return false;
    this.checks = 0;
    return performance.now() - this.began >= this.sliceMs;
  }

  /** Yields to the event loop and resets the slice clock; returns whether the search was stopped meanwhile. */
  async yield(): Promise<boolean> {
    await yieldMainThread();
    this.began = performance.now();
    this.checks = 0;
    return this.signal.aborted;
  }

  /** Gives the thread back where the stretch is used up; whether the search was stopped meanwhile. */
  async stopped(): Promise<boolean> {
    if (performance.now() - this.began < this.sliceMs) return this.signal.aborted;
    return this.yield();
  }
}

/** Where a result stands: its page and line. A title's line holds the search as its text, and is listed once, as the title. */
export const lineOf = (hit: HeadingHit | TextLineHit): string => `${hit.page}:${hit.kind === 'text' ? hit.line : hit.place.line ?? ''}`;

const scanOrder = (a: PageScan, b: PageScan): number => Number(a.near) - Number(b.near) || proximityRank(a.proximity) - proximityRank(b.proximity) || a.page - b.page;

interface Paged {
  readonly hits: (HeadingHit | TextLineHit)[];
  readonly pageLines: Map<number, number>;
  shown: number;
}

/**
 * Adds a page that leads to the best results as an index lists them: its best line but its titles' own, and how many
 * it holds. A page of titles' lines alone, or of a table of contents' beside titles, is listed as no line of its own:
 * its titles are, and a contents' entry only points to one.
 */
function addPage(paged: Paged, group: PageTextGroup, titled: ReadonlySet<string>, hasTitles: boolean): void {
  const lines = group.hits.filter((hit) => !titled.has(lineOf(hit)));
  const line = lines.find((hit) => !isContentsLine(hit.parts)) ?? (hasTitles ? undefined : lines[0]);
  paged.shown += group.count;
  if (!line) return;
  paged.hits.push(line);
  paged.pageLines.set(group.page, lines.length);
}

/**
 * Searches one book as far as it is read: `null` where it holds nothing, `'stopped'` where the search was. Every page is
 * counted; lines are made ready only on the pages that lead, until the book's few are full, both as a list of lines
 * and as an index lists them, a line a page.
 */
export async function searchShelfBook({ book, index }: ShelfHeld, parsed: ParsedQuery, slices: Slices): Promise<ShelfBookResult | null | 'stopped'> {
  const pages = index.indexedPages;
  if (pages.length === 0) return null;
  if (slices.aborted) return 'stopped';
  const query = resolveAlike(parsed, index.vocabulary);
  const titles = searchHeadings(pages, query, []);
  if (slices.due() && await slices.yield()) return 'stopped';
  const scans: PageScan[] = [];
  let lines = 0;
  let hasExactScan = false;
  for (let i = 0; i < pages.length; i++) {
    if (slices.aborted) return 'stopped';
    if (slices.due() && await slices.yield()) return 'stopped';
    const page = pages[i];
    const scan = page && fastScanPageText(page, query);
    if (scan) {
      scans.push(scan);
      lines += scan.count;
      if (!scan.near) hasExactScan = true;
    }
  }
  if (titles.length === 0 && lines === 0) return null;
  const top: (HeadingHit | TextLineHit)[] = titles.slice(0, TOP_TITLES);
  const paged: Paged = { hits: titles.slice(0, TOP_TITLES), pageLines: new Map(), shown: Math.min(titles.length, TOP_TITLES) };
  const titled = new Set(titles.map(lineOf));
  const orderedScans = query.terms.length === 1 && !query.alike ? scans : scans.sort(scanOrder);
  for (const scan of orderedScans) {
    if (top.length >= TOP_RESULTS && paged.hits.length >= TOP_RESULTS) break;
    const page = pages[scan.page];
    const group = page && searchPageText(page, query);
    if (!group) continue;
    if (top.length < TOP_RESULTS) top.push(...group.hits.slice(0, TOP_RESULTS - top.length));
    if (paged.hits.length < TOP_RESULTS) addPage(paged, group, titled, titles.length > 0);
  }
  const exact = hasExactScan || titles.some((title) => !title.near);
  const leading = titles[0];
  return {
    sha256: book.sha256,
    title: book.title,
    count: titles.length + lines,
    tier: leading && !leading.near && leading.rank <= 1 ? 0 : exact ? 1 : 2,
    top,
    byPage: paged.hits,
    pageLines: paged.pageLines,
    shown: paged.shown,
    alike: query.alike ? [...new Set(query.alike.flat())] : [],
    notes: NO_NOTES,
    ...(book.missing && { missing: true }),
  };
}

/** The books in the order they are listed: what leads first (`tier`), then by name, so a book keeps its place as others come. */
export function shelfOrder(a: ShelfBookResult, b: ShelfBookResult): number {
  return a.tier - b.tier || a.title.localeCompare(b.title);
}

/**
 * Every result of one book for a search of all books, as its list shows them once all are asked for: titles found as
 * typed, then lines by page, then what holds only a word one letter off. Searched a stretch at a time; `null` where the
 * search was stopped.
 */
export async function allShelfHits({ index }: ShelfHeld, parsed: ParsedQuery, signal: AbortSignal): Promise<readonly (HeadingHit | TextLineHit)[] | null> {
  const found = await runSlicedSearch(index.indexedPages, resolveAlike(parsed, index.vocabulary), [], signal);
  if (!found) return null;
  const lines = found.textPages.flatMap((group) => group.hits);
  const [typed, near] = [(hit: { readonly near?: boolean }): boolean => !hit.near, (hit: { readonly near?: boolean }): boolean => hit.near === true];
  return [...found.headings.filter(typed), ...lines.filter(typed), ...found.headings.filter(near), ...lines.filter(near)];
}
