import { mergeLineRects, charRect } from '../../read/readerGeometry';
import type { ReaderLine, ReaderPage } from '../../read/readerTypes';
import { foldChar } from '../../read/bookSearch';
import { isWholeWordMatch, parseSearchQuery } from '../../read/searchQuery';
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

const HYPHENS = '-\u00AD\u2010\u2011';
const LETTER = /\p{L}/u;
const SMALL_LETTER = /\p{Ll}/u;

/**
 * The page's text folded as the search folds it (lines joined by a space, white space single, a word a line's end
 * broke with a hyphen joined), each character with the page's character it came from.
 */
function foldedPage(lines: readonly ReaderLine[]): { readonly folded: string; readonly origin: readonly number[] } {
  let folded = '';
  const origin: number[] = [];
  const space = (from: number): void => {
    if (folded !== '' && !folded.endsWith(' ')) {
      folded += ' ';
      origin.push(from);
    }
  };
  let before: ReaderLine | null = null;
  for (const line of lines) {
    const end = before?.text.trimEnd() ?? '';
    // "light-" and, on the next line, "ning": the hyphen goes and the word is one, as the search's own text has it.
    if (end.length > 1 && HYPHENS.includes(end.at(-1) ?? ' ') && LETTER.test(end.at(-2) ?? '') && SMALL_LETTER.test(line.text.trimStart()[0] ?? '')) {
      const cut = folded.trimEnd().length - 1;
      folded = folded.slice(0, cut);
      origin.length = cut;
    } else space(-1);
    before = line;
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

/** Whether two page-point rectangles overlap within `tolerance` points on both axes. */
export function rectsOverlap(a: Rect, b: Rect, tolerance = 2): boolean {
  return a[0] <= b[2] + tolerance && a[2] >= b[0] - tolerance && a[1] <= b[3] + tolerance && a[3] >= b[1] - tolerance;
}

/**
 * Every match of `query` (single term, quoted phrase, or multi-word terms) on the page, in order, each as its line
 * boxes; and every word of `also`, the words found in place of a typed one, where it stands as a word of its own.
 */
export function findMarks(page: Pick<ReaderPage, 'lines'>, query: string, also: readonly string[] = []): Rect[][] {
  const parsed = parseSearchQuery(query);
  if (parsed.terms.length === 0) return [];
  const { folded, origin } = foldedPage(page.lines);
  const ranges: { readonly start: number; readonly end: number }[] = [];

  const collect = (needle: string, skipCovered: boolean): void => {
    if (!needle) return;
    let at = folded.indexOf(needle);
    while (at >= 0) {
      const end = at + needle.length;
      if (!skipCovered || !ranges.some((existing) => at < existing.end && end > existing.start)) {
        ranges.push({ start: at, end });
      }
      at = folded.indexOf(needle, end);
    }
  };

  if (parsed.terms.length === 1) {
    collect(parsed.terms[0]?.text ?? '', false);
  } else {
    collect(parsed.folded, false);
    for (const term of parsed.terms) collect(term.text, true);
  }
  for (const word of also) {
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) {
      if (isWholeWordMatch(folded, at, word.length)) ranges.push({ start: at, end: at + word.length });
    }
  }
  if (parsed.terms.length > 1 || also.length > 0) ranges.sort((a, b) => a.start - b.start || a.end - b.end);

  const marks: Rect[][] = [];
  for (const range of ranges) {
    const chars = origin.slice(range.start, range.end).filter((index) => index >= 0);
    const first = chars[0];
    const last = chars.at(-1);
    if (first !== undefined && last !== undefined) marks.push(rangeRects(page, first, last + 1));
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

/** The highlight at `point` (page points): the last made of those whose shapes, as the page draws them, hold it; `null` for none. */
export { highlightAt } from '../../read/pageHighlightShapes';
