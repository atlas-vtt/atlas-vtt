import type { ReaderLine } from '../../read/readerTypes';

/**
 * A page's text laid out to select over the page's picture: each word with the white space after it as one span, set
 * where the word is printed and stretched to its printed width, so a selection follows the words it covers. Pure: the
 * width of a text in the layer's font comes from `measure`.
 */

/** A text's width in the layer's font at a size of 100 pixels. */
export type Measure = (text: string) => number;

export interface TextSpan {
  readonly text: string;
  /** The index of its first character among the page's characters. */
  readonly first: number;
  /** Where the span's text box starts, in page points: its left edge and the top of its font size. */
  readonly x: number;
  readonly y: number;
  /** The span's printed horizontal width in page points. */
  readonly width: number;
  /** The font size, in page points. */
  readonly size: number;
  readonly scaleX: number;
  /** Letter spacing in `em` when horizontal width is matched without a CSS transform; `null` when `scaleX` / `angle` is used instead. */
  readonly letterSpacing: number | null;
  /** The writing direction's angle, in degrees. */
  readonly angle: number;
}

/** The share of a character box's height the layer's font size takes: boxes run from the font's ascender to its descender. */
const FONT_SHARE = 0.85;
/** A horizontal gap wider than this share of the line height splits into a new span (columns, tables). */
const GAP_SPLIT = 0.9;
/** A height or vertical jump larger than this share of the line height starts a new span (inline headings, scripts). */
const HEIGHT_SPLIT = 0.25;
/** Letter-spacing bounds (in `em`) within which horizontal width matches without inverting character order or needing a CSS transform. */
const MIN_LETTER_SPACING_EM = -0.22;
const MAX_LETTER_SPACING_EM = 0.35;
const SPACE = /\s/;

function isSpace(text: string, index: number): boolean {
  const code = text.charCodeAt(index);
  if (code === 32 || code === 9 || code === 10 || code === 13) return true;
  if (code < 128) return false;
  return SPACE.test(text[index] ?? '');
}

function span(text: string, first: number, x0: number, y0: number, x1: number, y1: number, angle: number, measure: Measure): TextSpan {
  const width = x1 - x0;
  const height = y1 - y0;
  const length = angle === 0 ? width : Math.max(width, height);
  const thickness = angle === 0 ? height : Math.min(width, height);
  const size = thickness * FONT_SHARE;
  const measured = (measure(text) * size) / 100;
  const scaleX = measured > 0 && length > 0 ? length / measured : 1;
  const spacing = angle === 0 && text.length >= 2 && size > 0 && measured > 0 && length > 0 ? (length - measured) / (text.length * size) : null;
  const letterSpacing = spacing !== null && spacing >= MIN_LETTER_SPACING_EM && spacing <= MAX_LETTER_SPACING_EM ? spacing : null;
  return { text, first, x: x0, y: y0 + (thickness - size) / 2, width: Math.max(0, width), size, scaleX, letterSpacing, angle };
}

interface WordBox {
  readonly start: number;
  readonly end: number;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

function wordBox(line: ReaderLine, start: number, end: number): WordBox {
  const { boxes } = line;
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (let at = start * 4, stop = end * 4; at < stop; at += 4) {
    const r0 = boxes[at] ?? 0;
    const r1 = boxes[at + 1] ?? 0;
    const r2 = boxes[at + 2] ?? 0;
    const r3 = boxes[at + 3] ?? 0;
    if (r0 < x0) x0 = r0;
    if (r1 < y0) y0 = r1;
    if (r2 > x1) x1 = r2;
    if (r3 > y1) y1 = r3;
  }
  return { start, end, x0, y0, x1, y1 };
}

/**
 * The spans of one line: contiguous words merged into one run (splitting only across column/tab gaps or size jumps),
 * keeping DOM node count and per-span transforms minimal while preserving exact selection bounds.
 */
export function layoutLine(line: ReaderLine, measure: Measure): TextSpan[] {
  const { text } = line;
  if (text.trim().length === 0) return [];
  const level = Math.abs(line.dir[1]) < 0.01 && line.dir[0] > 0;
  if (!level) {
    const [x0, y0, x1, y1] = line.box;
    return [span(text, line.first, x0, y0, x1, y1, (Math.atan2(line.dir[1], line.dir[0]) * 180) / Math.PI, measure)];
  }
  const words: WordBox[] = [];
  const len = text.length;
  for (let start = 0; start < len;) {
    let end = start;
    while (end < len && !isSpace(text, end)) end++;
    while (end < len && isSpace(text, end)) end++;
    words.push(wordBox(line, start, end));
    start = end;
  }
  const runs: TextSpan[] = [];
  let runStart = 0;
  let runEnd = 0;
  let rx0 = 0;
  let ry0 = 0;
  let rx1 = 0;
  let ry1 = 0;
  let open = false;

  const flush = (): void => {
    if (!open) return;
    runs.push(span(line.text.slice(runStart, runEnd), line.first + runStart, rx0, ry0, rx1, ry1, 0, measure));
    open = false;
  };

  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    if (!word) continue;
    const next = words[index + 1];
    // Trim a space box that reaches past the next word's left edge so adjacent runs never overlap.
    const right = next ? Math.max(word.x0, Math.min(word.x1, next.x0)) : word.x1;
    const wordHeight = word.y1 - word.y0;
    if (!open) {
      runStart = word.start;
      runEnd = word.end;
      rx0 = word.x0;
      ry0 = word.y0;
      rx1 = right;
      ry1 = word.y1;
      open = true;
      continue;
    }
    const runHeight = Math.max(1, ry1 - ry0);
    const gap = word.x0 - rx1;
    const heightDiff = Math.abs(wordHeight - runHeight);
    const topDiff = Math.abs(word.y0 - ry0);
    if (gap > runHeight * GAP_SPLIT || heightDiff > runHeight * HEIGHT_SPLIT || topDiff > runHeight * HEIGHT_SPLIT) {
      flush();
      runStart = word.start;
      runEnd = word.end;
      rx0 = word.x0;
      ry0 = word.y0;
      rx1 = right;
      ry1 = word.y1;
      open = true;
    } else {
      runEnd = word.end;
      if (word.y0 < ry0) ry0 = word.y0;
      if (word.y1 > ry1) ry1 = word.y1;
      if (right > rx1) rx1 = right;
    }
  }
  flush();
  return runs;
}
