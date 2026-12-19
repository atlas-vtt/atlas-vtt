import type { Rect } from '../geometry/rect';
import { foldQuery } from './bookSearch';

/**
 * Pure heading detection over a page's text lines. A line counts as a heading when it is short,
 * contains letters, is not page furniture or a prose sentence, and stands out typographically
 * against the body font size (clearly larger than body text, or bold at the page's largest size).
 * Adjacent wrapped lines in the same text block and style merge into one heading.
 */

/** One non-empty line extracted from a PDF page's structured text. */
export interface RawIndexLine {
  readonly text: string;
  /** Font size in points, rounded to a tenth. */
  readonly size: number;
  readonly bold: boolean;
  /** Line bounding box `[x0, y0, x1, y1]` in page points (origin top-left). */
  readonly rect: Rect;
  /** MuPDF text block index within the page, used to merge wrapped multi-line headings. */
  readonly block: number;
}

/** One page's extracted lines and height, as returned by the PDF worker for search indexing. */
export interface RawIndexPage {
  /** Page height in page points. */
  readonly height: number;
  readonly lines: readonly RawIndexLine[];
}

/** A heading detected on a page, possibly spanning several consecutive wrapped lines. */
export interface DetectedHeading {
  /** Zero-based index of the heading's first line in `RawIndexPage.lines`. */
  readonly line: number;
  /** Number of consecutive lines merged into this heading (at least 1). */
  readonly span: number;
  /** Font size in points, rounded to a tenth. */
  readonly size: number;
  /** Heading text with wrapped lines joined by a single space. */
  readonly title: string;
}

/** Compact tuple representation stored on disk: `[line, span, size, title]`. */
export type StoredHeadingTuple = readonly [number, number, number, string];

const HAS_LETTER = /\p{L}/u;
const SENTENCE_END = /(?<!\bcont)[.;!?]["”’)\]]*$/i;
const PAGE_NUM = /^(?:p\.?|page)?\s*\d+\s*$/i;
const DOTTED_TOC = /\.\s*\.\s*\.\s*\d+\s*$/;
const STAT_LABEL = /^\d+\s*(?:hp|ac|str|dex|con|int|wis|cha)\b/i;

const MIN_HEADING_CHARS = 2;
const MAX_HEADING_LINE_CHARS = 90;
const MAX_MERGED_HEADING_CHARS = 120;
const MAX_HEADING_WORDS = 14;
const FOOTER_BAND_START = 0.925;
const FOOTER_OVERRIDE_RATIO = 1.5;
const CLEAR_SIZE_RATIO = 1.18;
const MODEST_SIZE_RATIO = 1.14;
const MODEST_SIZE_DELTA_PT = 1.5;
const LARGEST_BOLD_MAX_WORDS = 8;
const SPLASH_MAX_LINES = 5;

/** Rounds a font size to 0.5 pt buckets for body-size mode estimation. */
function sizeBucket(size: number): number {
  return Math.round(size * 2) / 2;
}

/** Adds each letter-bearing line's character weight to `histogram`, keyed by 0.5 pt size bucket. */
export function accumulateBodySizes(histogram: Map<number, number>, lines: readonly Pick<RawIndexLine, 'text' | 'size'>[]): void {
  for (const line of lines) {
    if (line.size <= 0 || !HAS_LETTER.test(line.text)) continue;
    const bucket = sizeBucket(line.size);
    histogram.set(bucket, (histogram.get(bucket) ?? 0) + line.text.length);
  }
}

/** Returns the character-weighted mode font size from `histogram`, or `0` when empty. */
export function modeBodySize(histogram: ReadonlyMap<number, number>): number {
  let best = 0;
  let bestWeight = 0;
  for (const [size, weight] of histogram) {
    if (weight > bestWeight) {
      bestWeight = weight;
      best = size;
    }
  }
  return best;
}

/** Character-weighted mode font size of a single page's lines; `0` when the page has no letters. */
export function pageBodySize(lines: readonly Pick<RawIndexLine, 'text' | 'size'>[]): number {
  const histogram = new Map<number, number>();
  accumulateBodySizes(histogram, lines);
  return modeBodySize(histogram);
}

function isHeadingCandidate(
  line: RawIndexLine,
  pageBody: number,
  bookBody: number,
  pageMax: number,
  pageHeight: number,
  pageLineCount: number,
): boolean {
  const { text, size, bold, rect } = line;
  if (text.length < MIN_HEADING_CHARS || text.length > MAX_HEADING_LINE_CHARS) return false;
  if (!HAS_LETTER.test(text)) return false;
  if (PAGE_NUM.test(text) || DOTTED_TOC.test(text) || STAT_LABEL.test(text)) return false;

  const refBody = bookBody > 0 ? Math.max(pageBody, bookBody) : pageBody;
  if (refBody <= 0 || size <= 0) return false;
  const ratio = size / refBody;

  if (pageHeight > 0 && rect[1] / pageHeight > FOOTER_BAND_START && ratio < FOOTER_OVERRIDE_RATIO) return false;

  const words = text.split(/\s+/).length;
  if (words > MAX_HEADING_WORDS) return false;
  if (SENTENCE_END.test(text) && words >= 4 && ratio < 1.4) return false;
  if (text.endsWith(':') && words >= 5 && ratio < 1.3) return false;

  const clearlyLarger = ratio >= CLEAR_SIZE_RATIO || (ratio >= MODEST_SIZE_RATIO && size - refBody >= MODEST_SIZE_DELTA_PT);
  const largestBold = bold && size >= pageMax - 0.5 && size > refBody + 0.5 && words <= LARGEST_BOLD_MAX_WORDS;
  const splashTitle = pageLineCount <= SPLASH_MAX_LINES && bookBody > 0 && size >= bookBody * CLEAR_SIZE_RATIO;
  return clearlyLarger || largestBold || splashTitle;
}

interface OpenHeading {
  line: number;
  span: number;
  size: number;
  title: string;
  block: number;
  bold: boolean;
  lastY1: number;
  lastLineIndex: number;
}

/**
 * Detects headings on one page, merges consecutive wrapped lines of the same heading, and
 * deduplicates identical folded titles on the same page (keeping the largest or earliest).
 */
export function detectPageHeadings(page: RawIndexPage, bookBody = 0): DetectedHeading[] {
  const { lines, height } = page;
  if (lines.length === 0) return [];
  const pageBody = pageBodySize(lines);
  let pageMax = 0;
  for (const line of lines) if (line.size > pageMax) pageMax = line.size;

  const merged: OpenHeading[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!line || !isHeadingCandidate(line, pageBody, bookBody, pageMax, height, lines.length)) continue;
    const prev = merged.at(-1);
    if (
      prev &&
      index === prev.lastLineIndex + 1 &&
      line.block === prev.block &&
      Math.abs(line.size - prev.size) <= 0.5 &&
      line.bold === prev.bold &&
      line.rect[1] >= prev.lastY1 - line.size * 0.5 &&
      line.rect[1] - prev.lastY1 <= line.size * 0.8 &&
      prev.title.length + 1 + line.text.length <= MAX_MERGED_HEADING_CHARS
    ) {
      prev.span += 1;
      prev.title = `${prev.title} ${line.text}`;
      prev.lastY1 = line.rect[3];
      prev.lastLineIndex = index;
    } else {
      merged.push({
        line: index,
        span: 1,
        size: Math.round(line.size * 10) / 10,
        title: line.text,
        block: line.block,
        bold: line.bold,
        lastY1: line.rect[3],
        lastLineIndex: index,
      });
    }
  }

  // Keep only the most prominent (largest, then earliest) copy when one page repeats the exact title (e.g. section + statblock header).
  const kept = new Map<string, DetectedHeading>();
  const order: string[] = [];
  for (const item of merged) {
    const key = foldQuery(item.title);
    if (!key) continue;
    const candidate: DetectedHeading = { line: item.line, span: item.span, size: item.size, title: item.title };
    const existing = kept.get(key);
    if (!existing) {
      kept.set(key, candidate);
      order.push(key);
    } else if (candidate.size > existing.size) {
      kept.set(key, candidate);
    }
  }
  return order.flatMap((key) => {
    const heading = kept.get(key);
    return heading ? [heading] : [];
  });
}
