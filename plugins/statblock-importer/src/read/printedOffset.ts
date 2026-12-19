import type { Rect } from '../geometry/rect';

/**
 * The offset between a book's printed page numbers and the file's count, read off its pages' text: the number that
 * stands alone at the head or foot of a page ("12", "— 12 —"), or at the outer end of its running head or foot
 * ("24 Chapter One", "Page 178"). Each page votes once for each offset its numbers give; one offset is taken only where
 * it is steady across the pages: a wrong offset is worse than none. Pure.
 */

export interface NumberedLine {
  readonly text: string;
  readonly rect: Rect;
}

export interface NumberedPage {
  /** Zero-based, in the file. */
  readonly page: number;
  readonly height: number;
  readonly lines: readonly NumberedLine[];
}

/** A line whose middle lies within this share of the page's height from its top or foot is its running head or foot. */
export const BAND = 0.1;
/** Pages that must agree on the offset, at least. */
export const LEAST_PAGES = 8;
/** Of the pages that print a number in their head or foot, the share that must agree on the offset. */
export const LEAST_SHARE = 0.8;
/** The offset taken must have this many times the votes of the next. */
export const LEAD = 4;

/** A number alone, maybe set between dashes or bars. */
const ALONE = /^[\s\-–—|·•]*(\d{1,4})[\s\-–—|·•]*$/;
/** A number at the start of a running head or foot, before words. */
const LEADING = /^(\d{1,4})\s+\p{L}/u;
/** A number at the end of a running head or foot, after words. */
const TRAILING = /\p{L}[\p{L}\p{P}]*\s+(\d{1,4})$/u;

/** The numbers a page prints in its head or foot. */
function numbersOf(page: NumberedPage): Set<number> {
  const found = new Set<number>();
  for (const line of page.lines) {
    const middle = (line.rect[1] + line.rect[3]) / 2;
    if (page.height <= 0 || (middle > page.height * BAND && middle < page.height * (1 - BAND))) continue;
    const text = line.text.trim();
    const number = ALONE.exec(text)?.[1] ?? LEADING.exec(text)?.[1] ?? TRAILING.exec(text)?.[1];
    if (number !== undefined) found.add(Number(number));
  }
  return found;
}

/** The offset the pages agree on (a page's printed number less its count in the file from one), and how sure; `null` where they agree on none. */
export function printedOffset(pages: readonly NumberedPage[]): { readonly offset: number; readonly agreeing: number; readonly printing: number } | null {
  const votes = new Map<number, number>();
  let printing = 0;
  for (const page of pages) {
    const numbers = numbersOf(page);
    if (numbers.size === 0) continue;
    printing++;
    const offsets = new Set([...numbers].map((number) => number - (page.page + 1)));
    for (const offset of offsets) votes.set(offset, (votes.get(offset) ?? 0) + 1);
  }
  const ranked = [...votes].sort((a, b) => b[1] - a[1]);
  const [best, next] = ranked;
  if (!best) return null;
  const [offset, agreeing] = best;
  const steady = agreeing >= LEAST_PAGES && agreeing >= printing * LEAST_SHARE && agreeing >= (next?.[1] ?? 0) * LEAD;
  return steady ? { offset, agreeing, printing } : null;
}
