import { describe, expect, it } from 'vitest';
import { lineStream } from '../../src/detect/bookPages';
import type { BookLine, LineSpan } from '../../src/detect/detectTypes';
import type { Rect } from '../../src/geometry/rect';
import { analysePage } from '../../src/pipeline/analysePage';
import { EMPTY_CONTEXT, type BookContext } from '../../src/pipeline/analysisTypes';
import { pageGlyphs, type PageGlyphs } from '../../src/pipeline/pageGlyphs';
import type { PageContent } from '../../src/source/pdfTypes';
import { rawSpansRead } from '../../src/textReader/readTextBook';
import { lineChars, lineLetters, type Letter } from '../../src/textReader/teach/fixes/lineLetters';
import { HAND_FONTS, handPage, type HandRun } from '../support/handPage';

/** A book line's letters each take the box of the glyph they were read from, walked through what the book's reading did to the text. */

const RULED: BookContext = { ...EMPTY_CONTEXT, glyphs: [{ font: HAND_FONTS[0]?.name ?? '', space: 'unicode', code: 0xe541, text: '1' }] };

/** The page's lines as the book lays them out, and the letters of the line that starts with `start`. */
function lettersOf(runs: readonly HandRun[], start: string, context: BookContext = EMPTY_CONTEXT): { readonly line: BookLine; readonly letters: Letter[]; readonly content: PageContent } {
  const content = handPage(runs);
  const lines = lineStream([{ analysis: analysePage(content, context), art: [] }]);
  const line = lines.find((each) => each.text.startsWith(start));
  if (!line) throw new Error(`no line starts with "${start}"`);
  return { line, letters: lineLetters(line, pageGlyphs(content, context, rawSpansRead(lines, 0))), content };
}

/** The box of glyph `glyph` of raw span `span`, as the hand page sets it. */
function glyphBox(content: PageContent, span: number, glyph: number): Rect {
  const at = ((content.spans[span]?.charStart ?? 0) + glyph) * 8;
  const quads = content.quads;
  return [quads[at] ?? 0, quads[at + 1] ?? 0, quads[at + 6] ?? 0, quads[at + 7] ?? 0];
}

describe('the letters of a book line', () => {
  it('passes over the spaces the reading took out of a ligature split', () => {
    const { letters, content } = lettersOf([{ text: 'Diffi  culty', x: 50, baseline: 100, gaps: { 4: -10 } }], 'Difficulty');
    expect(letters.map((letter) => letter.text).join('')).toBe('Difficulty');
    expect(letters.map((letter) => letter.box)).toEqual([0, 1, 2, 3, 4, 7, 8, 9, 10, 11].map((glyph) => glyphBox(content, 0, glyph)));
  });

  it('passes over a soft hyphen in the middle of a span and at its end', () => {
    const { letters, content } = lettersOf([{ text: 'chal\u00adlenge shad\u00ad', x: 50, baseline: 100 }], 'challenge');
    expect(letters.map((letter) => letter.text).join('')).toBe('challenge shad');
    expect(letters[4]?.box).toEqual(glyphBox(content, 0, 5));
    expect(letters.at(-1)?.box).toEqual(glyphBox(content, 0, 14));
  });

  it('passes over white space the line collapsed, and boxes a character outside the BMP with its one glyph', () => {
    const { letters, content } = lettersOf([{ text: 'Pack  Tactics a\u{1F409}b', x: 50, baseline: 100 }], 'Pack');
    expect(letters.map((letter) => letter.text).join('')).toBe('Pack Tactics a\u{1F409}b');
    expect(letters.map((letter) => letter.box)).toEqual([0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((glyph) => glyphBox(content, 0, glyph)));
  });

  it('passes over a control code the line drops, and reads a no-break space as the space the line has', () => {
    const { letters, content } = lettersOf([{ text: 'Ste\u0002alth\u00a0+4', x: 50, baseline: 100 }], 'Stealth');
    expect(letters.map((letter) => letter.text).join('')).toBe('Stealth +4');
    expect(letters.map((letter) => letter.box)).toEqual([0, 1, 2, 4, 5, 6, 7, 8, 9, 10].map((glyph) => glyphBox(content, 0, glyph)));
  });

  it('reads small capitals joined to their capital from the raw span after it', () => {
    const { line, letters, content } = lettersOf([{ text: 'S', x: 50, baseline: 100, size: 10 }, { text: 'TR', x: 55, baseline: 100, size: 7 }, { text: ' 21', x: 62, baseline: 100, size: 10 }], 'STR');
    expect(line.spans[0]?.text).toBe('STR');
    expect(letters.slice(0, 3).map((letter) => letter.box)).toEqual([glyphBox(content, 0, 0), glyphBox(content, 1, 0), glyphBox(content, 1, 1)]);
  });

  it('reads the raw spans the line joined and no other: not a copy drawn over the capital, which the line left out', () => {
    const { letters, content } = lettersOf([{ text: 'S', x: 50, baseline: 100, size: 10 }, { text: 'S', x: 50, baseline: 100, size: 10 }, { text: 'TR', x: 55, baseline: 100, size: 7 }], 'STR');
    expect(letters.slice(0, 3).map((letter) => letter.box)).toEqual([glyphBox(content, 0, 0), glyphBox(content, 2, 0), glyphBox(content, 2, 1)]);
    const caps = lettersOf([{ text: 'S', x: 50, baseline: 100, size: 10 }, { text: 'S', x: 50, baseline: 100, size: 10 }, { text: 'ST', x: 55, baseline: 100, size: 7 }], 'SST');
    expect(caps.letters.slice(0, 3).map((letter) => letter.box)).toEqual([glyphBox(caps.content, 0, 0), glyphBox(caps.content, 2, 0), glyphBox(caps.content, 2, 1)]);
  });

  it('reads the raw span the line joined, not one before it in the page\'s order that reads alike', () => {
    const { line, letters, content } = lettersOf([{ text: 'S', x: 50, baseline: 100, size: 10 }, { text: 'TR', x: 300, baseline: 100, size: 7 }, { text: 'TR', x: 55, baseline: 100, size: 7 }], 'STR');
    expect(line.spans.map((span) => span.text)).toEqual(['STR', 'TR']);
    expect(letters.slice(0, 3).map((letter) => letter.box)).toEqual([glyphBox(content, 0, 0), glyphBox(content, 2, 0), glyphBox(content, 2, 1)]);
  });

  it('gives a character a rule put in a glyph\'s place that glyph\'s box', () => {
    const { letters, content } = lettersOf([{ text: 'Tier \ue541', x: 50, baseline: 100 }], 'Tier', RULED);
    expect(letters.map((letter) => letter.text).join('')).toBe('Tier 1');
    expect(letters.at(-1)?.box).toEqual(glyphBox(content, 0, 5));
  });

  it('marks a symbol font\'s glyph, which the reader keeps no place for, and gives the space put between two spans set apart no box', () => {
    const { line, letters, content } = lettersOf([{ text: 'Str', x: 50, baseline: 100 }, { text: '21', x: 73, baseline: 100 }, { text: '−', x: 90, baseline: 100, font: 2 }, { text: '2', x: 95, baseline: 100 }], 'Str');
    expect(letters.map((letter) => [letter.text, letter.kept])).toEqual([['S', 0], ['t', 1], ['r', 2], [' ', null], ['2', 4], ['1', 5], [' ', null], ['−', null], ['2', 7]]);
    expect(lineChars(line).map((char) => char.text).join('')).toBe('Str 21 2');
    expect(letters.map((letter) => letter.box)).toEqual([glyphBox(content, 0, 0), glyphBox(content, 0, 1), glyphBox(content, 0, 2), null, glyphBox(content, 1, 0), glyphBox(content, 1, 1), null, glyphBox(content, 2, 0), glyphBox(content, 3, 0)]);
  });

  it('gives no boxes to a span whose glyphs do not pair with its characters', () => {
    const { letters } = lettersOf([{ text: 'lost', x: 50, baseline: 100, glyphs: 3 }], 'lost');
    expect(letters.map((letter) => letter.box)).toEqual([null, null, null, null]);
  });

  it('gives no boxes to the rest of a span from where its text and its glyphs part, and never guesses past it', () => {
    const box = (x: number): Rect => [x, 0, x + 5, 10];
    const span: LineSpan = { id: 'p0:s0', raw: ['p0:s0'], text: 'abcd', bbox: [0, 0, 20, 10], look: '', face: '', size: 10, color: 0, bold: false, italic: false, symbol: false };
    const line: BookLine = { index: 0, id: 'p0:l0', page: 0, region: 0, column: 0, container: null, block: 0, bbox: span.bbox, regionBox: span.bbox, text: span.text, spans: [span], look: '', size: 10, bullet: false, onArt: false, endHyphen: null };
    const glyphs: PageGlyphs = { page: 0, spans: [{ bbox: span.bbox, glyphs: [{ text: 'a', box: box(0) }, { text: 'b', box: box(5) }, { text: 'x', box: box(10) }, { text: 'd', box: box(15) }] }] };
    expect(lineLetters(line, glyphs).map((letter) => letter.box)).toEqual([box(0), box(5), null, null]);
  });
});
