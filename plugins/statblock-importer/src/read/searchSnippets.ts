import type { Rect } from '../geometry/rect';
import type { StoredIndexPage } from '../store/searchIndexFiles';
import { foldQuery, foldText, originOf, type FoldedText, type Snippet } from './bookSearch';
import { detectPageHeadings, type DetectedHeading, type RawIndexPage, type StoredHeadingTuple } from './headingDetect';
import type { SnippetPart } from './searchModel';

/**
 * In-memory page records for book search, hydration from worker or disk data, line-box lookup,
 * and multi-term snippet construction. Pure.
 */

const SNIPPET_REACH = 36;
const UNPRINTABLE = / *[\p{Co}\p{Cc}\p{Cn}\uFFFD]+ */gu;

export interface IndexedHeading {
  readonly line: number;
  readonly span: number;
  readonly size: number;
  readonly title: string;
  readonly folded: string;
  readonly rects: readonly Rect[];
  readonly top: number | null;
}

export interface IndexedPage {
  readonly page: number;
  /** Joined page text (lines separated by a single space) and its folded copy. */
  readonly folded: FoldedText;
  /** Original start offset in `folded.text` for each line of the page. */
  readonly lineStarts: Int32Array;
  /** Flat `[x0, y0, x1, y1, ...]` per line in page points. */
  readonly rects: Int16Array;
  /** Number of non-empty lines on this page. */
  readonly lineCount: number;
  /** Pre-folded detected headings on this page. */
  readonly headings: readonly IndexedHeading[];
}

export interface FoldedSpan {
  readonly start: number;
  readonly end: number;
}

function readable(text: string): string {
  return text.replace(UNPRINTABLE, ' ');
}

/** Where a folded stretch that ends before `end` ends in the text: right after its last character, before a hyphen and line break the fold left out. */
function endOf(folded: FoldedText, end: number): number {
  return end <= 0 ? 0 : originOf(folded, end - 1) + 1;
}

/** Line box `[x0, y0, x1, y1]` for line `index`, or `null` if out of bounds or zero-sized. */
export function lineRectOf(rects: Int16Array, index: number): Rect | null {
  const base = index * 4;
  if (base < 0 || base + 3 >= rects.length) return null;
  const x0 = rects[base] ?? 0;
  const y0 = rects[base + 1] ?? 0;
  const x1 = rects[base + 2] ?? 0;
  const y1 = rects[base + 3] ?? 0;
  return x1 > x0 || y1 > y0 ? [x0, y0, x1, y1] : null;
}

/** Collects non-empty line boxes for lines `[from .. to]` inclusive (clamped to `maxRects`). */
export function lineRectsInRange(rects: Int16Array, from: number, to: number, maxRects = 3): Rect[] {
  const out: Rect[] = [];
  const end = Math.min(to, from + maxRects - 1);
  for (let line = from; line <= end; line++) {
    const rect = lineRectOf(rects, line);
    if (rect) out.push(rect);
  }
  return out;
}

function hydrateHeadings(tuples: readonly StoredHeadingTuple[], rects: Int16Array): IndexedHeading[] {
  const headings: IndexedHeading[] = [];
  for (const [line, span, size, title] of tuples) {
    const folded = foldQuery(title);
    if (!folded) continue;
    const boxes = lineRectsInRange(rects, line, line + span - 1, Math.max(1, span));
    headings.push({ line, span, size, title, folded, rects: boxes, top: boxes[0]?.[1] ?? null });
  }
  return headings;
}

function computeLineStarts(joined: string): Int32Array {
  if (!joined) return new Int32Array(0);
  let count = 1;
  for (let at = joined.indexOf('\n'); at >= 0; at = joined.indexOf('\n', at + 1)) count++;
  const starts = new Int32Array(count);
  let cursor = 1;
  for (let at = joined.indexOf('\n'); at >= 0; at = joined.indexOf('\n', at + 1)) {
    starts[cursor++] = at + 1;
  }
  return starts;
}

/** Hydrates a `StoredIndexPage` (from disk or worker conversion) into a searchable `IndexedPage`. */
export function hydrateStoredPage(page: number, stored: StoredIndexPage): IndexedPage {
  const lineStarts = computeLineStarts(stored.t);
  const rects = Int16Array.from(stored.r);
  // Each cleaned line already has single spaces and no edge whitespace, so replacing '\n' with ' ' preserves every index in `lineStarts`.
  // A word a line's end broke with a hyphen is compared as one word.
  const folded = foldText(stored.t, true);
  const headings = hydrateHeadings(stored.h, rects);
  return { page, folded, lineStarts, rects, lineCount: lineStarts.length, headings };
}

/** Converts a `RawIndexPage` from the PDF worker into its compact `StoredIndexPage` form. */
export function rawToStoredPage(raw: RawIndexPage, bookBody: number): StoredIndexPage {
  const detected: DetectedHeading[] = detectPageHeadings(raw, bookBody);
  const rects: number[] = [];
  const texts: string[] = [];
  for (const line of raw.lines) {
    texts.push(line.text);
    rects.push(line.rect[0], line.rect[1], line.rect[2], line.rect[3]);
  }
  const headings: StoredHeadingTuple[] = detected.map((each) => [each.line, each.span, each.size, each.title]);
  return { t: texts.join('\n'), r: rects, h: headings };
}

/** Builds a searchable `IndexedPage` directly from a worker `RawIndexPage` and its `StoredIndexPage`. */
export function buildIndexedPage(page: number, raw: RawIndexPage, bookBody: number): { readonly indexed: IndexedPage; readonly stored: StoredIndexPage } {
  const stored = rawToStoredPage(raw, bookBody);
  return { indexed: hydrateStoredPage(page, stored), stored };
}

/** Maps a folded character index on `page` to its zero-based line index via binary search. */
export function lineIndexAt(page: Pick<IndexedPage, 'folded' | 'lineStarts' | 'lineCount'>, foldedIndex: number): number {
  if (page.lineCount <= 1) return 0;
  const orig = originOf(page.folded, foldedIndex);
  let lo = 0;
  let hi = page.lineCount - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((page.lineStarts[mid] ?? 0) <= orig) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Builds a readable `Snippet` (`before`, `match`, `after`) and multi-highlight `SnippetPart[]`
 * around one or more folded match spans on `folded`. Spans are merged if overlapping.
 */
export function buildSnippet(folded: FoldedText, spans: readonly FoldedSpan[]): { readonly snippet: Snippet; readonly parts: SnippetPart[] } {
  const sorted = [...spans].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: { start: number; end: number }[] = [];
  for (const span of sorted) {
    if (span.end <= span.start) continue;
    const prev = merged.at(-1);
    if (prev && span.start <= prev.end) prev.end = Math.max(prev.end, span.end);
    else merged.push({ start: span.start, end: span.end });
  }
  const primary = merged[0] ?? { start: 0, end: 0 };
  const last = merged.at(-1) ?? primary;

  const firstStart = originOf(folded, primary.start);
  const firstEnd = endOf(folded, primary.end);
  const lastEnd = endOf(folded, last.end);

  let from = Math.max(0, firstStart - SNIPPET_REACH);
  let to = Math.min(folded.text.length, Math.max(firstEnd, Math.min(lastEnd, firstStart + SNIPPET_REACH * 2)) + SNIPPET_REACH);
  if (from > 0) from = folded.text.indexOf(' ', from) + 1 || from;
  if (from > firstStart) from = firstStart;
  if (to < folded.text.length) to = Math.max(firstEnd, folded.text.lastIndexOf(' ', to));
  if (to < firstEnd) to = firstEnd;

  const prefix = from > 0 ? '…' : '';
  const suffix = to < folded.text.length ? '…' : '';
  const snippet: Snippet = {
    before: `${prefix}${readable(folded.text.slice(from, firstStart))}`,
    match: readable(folded.text.slice(firstStart, firstEnd)),
    after: `${readable(folded.text.slice(firstEnd, to))}${suffix}`,
  };

  const parts: SnippetPart[] = [];
  let cursor = from;
  for (const span of merged) {
    const start = originOf(folded, span.start);
    const end = endOf(folded, span.end);
    if (start >= to) break;
    const clampedEnd = Math.min(end, to);
    if (start > cursor) {
      const text = `${cursor === from ? prefix : ''}${readable(folded.text.slice(cursor, start))}`;
      if (text) parts.push({ text, match: false });
    }
    const matched = readable(folded.text.slice(Math.max(cursor, start), clampedEnd));
    if (matched) parts.push({ text: matched, match: true });
    cursor = Math.max(cursor, clampedEnd);
  }
  if (cursor < to) {
    const tail = `${cursor === from ? prefix : ''}${readable(folded.text.slice(cursor, to))}${suffix}`;
    if (tail) parts.push({ text: tail, match: false });
  } else if (suffix) {
    parts.push({ text: suffix, match: false });
  }
  if (parts.length === 0) parts.push({ text: snippet.match, match: true });
  return { snippet, parts };
}
