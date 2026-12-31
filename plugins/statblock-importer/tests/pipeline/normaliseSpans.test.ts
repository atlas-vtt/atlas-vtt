import { describe, expect, it } from 'vitest';
import { EMPTY_CONTEXT } from '../../src/pipeline/analysisTypes';
import { normaliseSpans } from '../../src/pipeline/normaliseSpans';
import type { PageContent, RawSpan } from '../../src/source/pdfTypes';

type Print = readonly [text: string, x0: number, x1: number, font: number, baseline?: number];

/** A page of 9 pt spans, their letters spread evenly between their edges. */
function texts(prints: readonly Print[]): string[] {
  const quads: number[] = [];
  const spans = prints.map(([text, x0, x1, font, baseline = 100], line): RawSpan => {
    const charStart = quads.length / 8;
    const wide = (x1 - x0) / text.length;
    for (let at = 0; at < text.length; at++) quads.push(x0 + at * wide, 91, x0 + (at + 1) * wide, 91, x0 + at * wide, 101, x0 + (at + 1) * wide, 101);
    return { text, bbox: [x0, 91, x1, 101], font, size: 9, color: 0, charStart, origin: [x0, baseline], block: 0, line, invisible: false };
  });
  const face = { mono: false, serif: false };
  const fonts = [{ name: 'Quill-Bold', family: 'Quill', bold: true, italic: false, ...face }, { name: 'Quill', family: 'Quill', bold: false, italic: false, ...face }, { name: 'Quill-Italic', family: 'Quill', bold: false, italic: true, ...face }];
  const content: PageContent = { index: 0, width: 600, height: 800, fonts, spans, quads: Float32Array.from(quads), unmapped: [], images: [], vectors: [] };
  return normaliseSpans(content, EMPTY_CONTEXT).map(({ text }) => text);
}

describe('a word space in a font of its own', () => {
  it('goes to the word before it, however tight the line is set', () => {
    expect(texts([['2nd', 461, 474.7, 0], [' ', 474.5, 476.7, 1], ['heal', 475.8, 490, 2]])).toEqual(['2nd ', ' ', 'heal']);
  });

  it('is no word space of a span that has one, or that stands elsewhere', () => {
    expect(texts([['2nd ', 461, 476, 0], [' ', 476, 478, 1], ['heal', 478, 490, 2]])).toEqual(['2nd ', ' ', 'heal']);
    expect(texts([['2nd', 461, 474.7, 0], [' ', 60, 62, 1, 112], ['heal', 62, 76, 2, 112]])).toEqual(['2nd', ' ', 'heal']);
  });
});
