import type { BookLine, LineSpan } from '../../../detect/detectTypes';
import { spanText } from '../../../detect/textNorm';
import type { Rect } from '../../../geometry/rect';
import type { SpanId } from '../../../pipeline/analysisTypes';
import { spanIndex } from '../../../pipeline/normaliseSpans';
import type { PageGlyphs } from '../../../pipeline/pageGlyphs';

/**
 * A book line's characters: as the reader keeps them (`lineChars`), and as the screen sees them, each with the box of
 * the glyph it came from (`lineLetters`). The line knows a box per span only; its page's glyphs know where every letter
 * stands, and a span's text is walked against the glyphs it was read from to pair them. Pure.
 */

export interface LineChar {
  readonly text: string;
  /** `null` for the space put between two spans that print none. */
  readonly span: SpanId | null;
}

/** Spans further apart than this share of the text size are separate words. */
const WORD_GAP = 0.2;

/** Whether the line puts a space between the character last written and `span`, set this far after `before`. */
function spaceBefore(last: string | undefined, before: LineSpan | null, span: LineSpan): boolean {
  return before !== null && last !== undefined && last.trim() !== '' && !/^\s/.test(span.text) && span.bbox[0] - before.bbox[2] > WORD_GAP * span.size;
}

export function lineChars(line: BookLine): LineChar[] {
  const out: LineChar[] = [];
  let before: LineSpan | null = null;
  for (const span of line.spans) {
    if (span.symbol || span.text === '') continue;
    if (spaceBefore(out[out.length - 1]?.text, before, span)) out.push({ text: ' ', span: null });
    for (const text of span.text) out.push({ text, span: span.id });
    before = span;
  }
  return out;
}

/** A character of a line as the screen sees it: the glyphs of a symbol font too, which the reader leaves out of `lineChars`. */
export interface Letter {
  readonly text: string;
  /** The box of the glyph it came from; `null` for a space put between two spans and where the walk could not place it. */
  readonly box: Rect | null;
  /** Its place in `lineChars`; `null` for a symbol font's glyph and for a space put between two spans. */
  readonly kept: number | null;
}

/** The characters of the raw spans `span` was read from, in order, each with its glyph's box; the walk takes what it needs. */
function* readChars(span: LineSpan, glyphs: PageGlyphs): Generator<{ readonly char: string; readonly box: Rect }> {
  for (const id of span.raw) {
    const raw = glyphs.spans[spanIndex(id)];
    if (!raw?.glyphs) return;
    const boxes: Rect[] = [];
    let text = '';
    for (const glyph of raw.glyphs) {
      text += glyph.text;
      for (let unit = 0; unit < glyph.text.length; unit++) boxes.push(glyph.box);
    }
    let unit = 0;
    for (const char of text) {
      const box = boxes[unit];
      if (box) yield { char, box };
      unit += char.length;
    }
  }
}

/**
 * The box of each character of `span`'s text, walked against the glyphs it was read from as the book's reading made the
 * text: what the line's text leaves out (controls, soft hyphens, white space collapsed) is passed over, and a character
 * a rule put in a glyph's place has that glyph's box. Where a character is not the next one read, the walk has lost its
 * way and the rest of the span has no boxes.
 */
function spanBoxes(span: LineSpan, glyphs: PageGlyphs): (Rect | null)[] {
  const wanted = [...span.text];
  const boxes: (Rect | null)[] = wanted.map(() => null);
  const read = readChars(span, glyphs);
  let space = false;
  const next = (): { readonly text: string; readonly box: Rect } | null => {
    for (let step = read.next(); !step.done; step = read.next()) {
      const text = spanText(step.value.char);
      if (text !== '' && !(space && text === ' ')) return { text, box: step.value.box };
    }
    return null;
  };
  for (const [at, char] of wanted.entries()) {
    const found = next();
    if (found?.text !== char) break;
    boxes[at] = found.box;
    space = char === ' ';
  }
  return boxes;
}

/** A line's letters as `glyphs` places them for its page; where the page cannot be read, none of them has a box. */
export function lettersFrom(glyphs: (page: number) => PageGlyphs | null): (line: BookLine) => Letter[] {
  return (line) => lineLetters(line, glyphs(line.page) ?? { page: line.page, spans: [] });
}

export function lineLetters(line: BookLine, glyphs: PageGlyphs): Letter[] {
  const kept = new Map<string, number>();
  const nth = new Map<SpanId, number>();
  lineChars(line).forEach((char, at) => {
    if (!char.span) return;
    const count = nth.get(char.span) ?? 0;
    nth.set(char.span, count + 1);
    kept.set(`${char.span}:${count}`, at);
  });
  const out: Letter[] = [];
  let before: LineSpan | null = null;
  for (const span of line.spans) {
    if (span.text === '') continue;
    if (spaceBefore(out[out.length - 1]?.text, before, span)) out.push({ text: ' ', box: null, kept: null });
    const boxes = spanBoxes(span, glyphs);
    [...span.text].forEach((text, at) => out.push({ text, box: boxes[at] ?? null, kept: span.symbol ? null : kept.get(`${span.id}:${at}`) ?? null }));
    before = span;
  }
  return out;
}
