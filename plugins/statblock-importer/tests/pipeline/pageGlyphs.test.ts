import { describe, expect, it } from 'vitest';
import { EMPTY_CONTEXT } from '../../src/pipeline/analysisTypes';
import { normaliseSpans } from '../../src/pipeline/normaliseSpans';
import { pageGlyphs } from '../../src/pipeline/pageGlyphs';
import { HAND_FONTS, handPage } from '../support/handPage';

/** A page's glyphs give each raw character the text the book's reading took from it, with the box of its own glyph. */

const RULED = { ...EMPTY_CONTEXT, glyphs: [{ font: HAND_FONTS[0]?.name ?? '', space: 'unicode' as const, code: 0xe541, text: '1' }] };

describe('the glyphs of a page', () => {
  const content = handPage([
    { text: 'Diffi  culty', x: 50, baseline: 100, gaps: { 4: -10 } },
    { text: 'chal\u00adlenge shad\u00ad', x: 50, baseline: 120 },
    { text: 'Tier \ue541', x: 50, baseline: 140 },
    { text: 'a\u{1F409}b', x: 50, baseline: 160 },
    { text: 'lost', x: 50, baseline: 180, glyphs: 3 },
  ]);
  const glyphs = pageGlyphs(content, RULED, new Set(content.spans.map((_span, at) => at)));
  const texts = (span: number): string[] | undefined => glyphs.spans[span]?.glyphs?.map((glyph) => glyph.text);

  it('gives every raw character the text the reading put in the span, so that joined they are the span\'s text', () => {
    const spans = normaliseSpans(content, RULED);
    expect(glyphs.spans.map((span) => span.glyphs?.map((glyph) => glyph.text).join('') ?? null)).toEqual([...spans.slice(0, 4).map((span) => span.text), null]);
  });

  it('gives nothing for the spaces of a ligature split and a soft hyphen inside a span, keeps one ending it, and gives a remapped glyph its rule\'s text', () => {
    expect(texts(0)).toEqual(['D', 'i', 'f', 'f', 'i', '', '', 'c', 'u', 'l', 't', 'y']);
    expect(texts(1)?.slice(3, 6)).toEqual(['l', '', 'l']);
    expect(texts(1)?.at(-1)).toBe('\u00ad');
    expect(texts(2)?.at(-1)).toBe('1');
  });

  it('boxes each character with its own glyph, a character outside the BMP with its one glyph, and gives no glyphs to a span whose glyphs do not pair with its characters', () => {
    expect(glyphs.spans[0]?.glyphs?.[7]?.box).toEqual([75, 92, 80, 102]);
    const dragon = glyphs.spans[3]?.glyphs?.map((glyph) => glyph.box[0]);
    expect(dragon).toEqual([50, 55, 55, 60]);
    expect(glyphs.spans[4]).toEqual({ bbox: content.spans[4]?.bbox, glyphs: null });
  });

  it('gives no glyphs to a raw span the book\'s lines do not read', () => {
    expect(pageGlyphs(content, RULED, new Set([0, 1, 3])).spans.map((span) => span.glyphs !== null)).toEqual([true, true, false, true, false]);
  });
});
