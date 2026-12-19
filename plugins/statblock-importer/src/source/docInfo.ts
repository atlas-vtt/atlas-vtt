import { COVERAGE_SAMPLES, MIN_PAGE_LETTERS } from './PdfSource';
import type { OutlineEntry, PageContent, TextCoverage } from './pdfTypes';

/** Pure helpers for the document summary: sample pages, text coverage, outline shape. */

/** Up to `count` page indices spread evenly over the book, first and last included. */
export function samplePages(pageCount: number, count = COVERAGE_SAMPLES): number[] {
  if (pageCount <= count) return Array.from({ length: pageCount }, (_, index) => index);
  const pages = new Set<number>();
  for (let i = 0; i < count; i++) pages.add(Math.round((i * (pageCount - 1)) / (count - 1)));
  return [...pages];
}

const LETTER = /\p{L}/u;

/** Letters in the page's visible spans that lie on the page. */
export function visibleLetters(page: PageContent): number {
  let letters = 0;
  for (const span of page.spans) {
    if (span.invisible) continue;
    const cx = (span.bbox[0] + span.bbox[2]) / 2;
    const cy = (span.bbox[1] + span.bbox[3]) / 2;
    if (cx < 0 || cy < 0 || cx > page.width || cy > page.height) continue;
    for (const char of span.text) if (LETTER.test(char)) letters++;
  }
  return letters;
}

export function coverageOf(sampled: readonly number[], letters: readonly number[]): TextCoverage {
  const withText = sampled.filter((_, index) => (letters[index] ?? 0) >= MIN_PAGE_LETTERS);
  const kind = withText.length === 0 ? 'none' : withText.length === sampled.length ? 'all' : 'some';
  return { sampled, withText, kind };
}

export interface RawOutlineItem {
  readonly title?: string | undefined;
  readonly page?: number | undefined;
  /** The height on its page the entry's destination names, in page points. */
  readonly top?: number | null | undefined;
  readonly down?: readonly RawOutlineItem[] | undefined;
}

const MAX_OUTLINE_DEPTH = 8;

export function outlineOf(items: readonly RawOutlineItem[] | null, pageCount: number, depth = 0): OutlineEntry[] {
  if (!items || depth > MAX_OUTLINE_DEPTH) return [];
  return items.map((item) => ({
    title: (item.title ?? '').trim(),
    page: item.page !== undefined && item.page >= 0 && item.page < pageCount ? item.page : null,
    top: item.top ?? null,
    children: outlineOf(item.down ?? null, pageCount, depth + 1),
  }));
}

/** Whether the bytes start like a PDF (the header may follow up to 1 KB of junk). */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 1024);
  for (let i = 0; i + 4 < head.length; i++) {
    if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) return true;
  }
  return false;
}
