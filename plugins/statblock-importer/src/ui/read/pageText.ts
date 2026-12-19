import { mergeLineRects, charRect } from '../../read/readerGeometry';
import type { ReaderLine, ReaderPage } from '../../read/readerTypes';
import { foldChar, foldQuery } from '../../read/bookSearch';
import { containsPoint, type Rect } from '../../geometry/rect';
import type { Highlight } from '../../read/readerTypes';
import type { PageSelection } from './readerFocus';

/** A page's text as the reader works with it: a selection as text and line boxes, and the matches of a search. Pure. */

const SPACE = /\s/;

/** The line holding the page's character `index`, counted over the page. */
function lineAt(lines: readonly ReaderLine[], index: number): ReaderLine | null {
  return lines.find((line) => index >= line.first && index < line.first + line.text.length) ?? null;
}

/** The boxes of the page's characters `from` to `to` (the end left out), one per line, white space at the ends left out. */
export function rangeRects(page: Pick<ReaderPage, 'lines'>, from: number, to: number): Rect[] {
  const boxes: Rect[] = [];
  for (const line of page.lines) {
    const start = Math.max(from, line.first) - line.first;
    const end = Math.min(to, line.first + line.text.length) - line.first;
    for (let index = start; index < end; index++) {
      if (!SPACE.test(line.text[index] ?? ' ')) boxes.push(charRect(line, index));
    }
  }
  return mergeLineRects(boxes);
}

/** The page's characters `from` to `to` (the end left out) as a selection: its text on one line, and its line boxes. */
export function selectionOf(page: Pick<ReaderPage, 'lines'>, pageIndex: number, from: number, to: number): PageSelection | null {
  if (to <= from || !lineAt(page.lines, from)) return null;
  const parts = page.lines.flatMap((line) => {
    const start = Math.max(from, line.first) - line.first;
    const end = Math.min(to, line.first + line.text.length) - line.first;
    return end > start ? [line.text.slice(start, end)] : [];
  });
  const text = parts.join(' ').replace(/\s+/g, ' ').trim();
  const rects = rangeRects(page, from, to);
  return text && rects.length > 0 ? { page: pageIndex, rects, text } : null;
}

/** The page's text folded as the search folds it (lines joined by a space, white space single), each character with the page's character it came from. */
function foldedPage(lines: readonly ReaderLine[]): { readonly folded: string; readonly origin: readonly number[] } {
  let folded = '';
  const origin: number[] = [];
  const space = (from: number): void => {
    if (folded !== '' && !folded.endsWith(' ')) {
      folded += ' ';
      origin.push(from);
    }
  };
  for (const line of lines) {
    space(-1);
    for (let index = 0; index < line.text.length; index++) {
      const char = line.text[index] ?? ' ';
      if (SPACE.test(char)) {
        space(line.first + index);
        continue;
      }
      for (const part of foldChar(char)) {
        folded += part;
        origin.push(line.first + index);
      }
    }
  }
  return { folded, origin };
}

/** Every match of `query` on the page, in order and as the search counts them, each as its line boxes. */
export function findMarks(page: Pick<ReaderPage, 'lines'>, query: string): Rect[][] {
  const wanted = foldQuery(query);
  if (!wanted) return [];
  const { folded, origin } = foldedPage(page.lines);
  const marks: Rect[][] = [];
  let at = folded.indexOf(wanted);
  while (at >= 0) {
    const chars = origin.slice(at, at + wanted.length).filter((index) => index >= 0);
    const first = chars[0];
    const last = chars.at(-1);
    if (first !== undefined && last !== undefined) marks.push(rangeRects(page, first, last + 1));
    at = folded.indexOf(wanted, at + wanted.length);
  }
  return marks;
}

/** The page's characters a set of line boxes covers: those whose middle lies in one of them, in reading order. */
function coveredChars(page: Pick<ReaderPage, 'lines'>, rects: readonly Rect[]): number[] {
  const covered: number[] = [];
  for (const line of page.lines) {
    for (let index = 0; index < line.text.length; index++) {
      if (SPACE.test(line.text[index] ?? ' ')) continue;
      const [left, top, right, bottom] = charRect(line, index);
      if (rects.some((rect) => containsPoint(rect, (left + right) / 2, (top + bottom) / 2, 0.5))) covered.push(line.first + index);
    }
  }
  return covered;
}

/**
 * What is left of `highlight` once the text in `over` is highlighted anew: a text is highlighted once, so the new
 * highlight takes what the two share. The stretches `over` leaves of it, each as a selection, in reading order (none
 * where it covers the whole); `null` where the two share no text and the highlight stays as it is.
 */
export function highlightBeside(page: Pick<ReaderPage, 'lines'>, highlight: Pick<Highlight, 'page' | 'rects'>, over: readonly Rect[]): PageSelection[] | null {
  const own = coveredChars(page, highlight.rects);
  const taken = new Set(coveredChars(page, over));
  if (!own.some((index) => taken.has(index))) return null;
  const runs: [number, number][] = [];
  let open: [number, number] | null = null;
  for (const index of own) {
    if (taken.has(index)) open = null;
    else if (open) open[1] = index;
    else runs.push(open = [index, index]);
  }
  return runs.flatMap(([from, to]) => selectionOf(page, highlight.page, from, to + 1) ?? []);
}

/** The highlight at `point` (page points): the last made of those whose line boxes hold it; `null` for none. */
export function highlightAt(highlights: readonly Highlight[], point: { readonly x: number; readonly y: number }): Highlight | null {
  return highlights.findLast((highlight) => highlight.rects.some((rect) => containsPoint(rect, point.x, point.y, 1))) ?? null;
}
