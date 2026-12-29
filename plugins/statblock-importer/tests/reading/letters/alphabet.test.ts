import { describe, expect, it } from 'vitest';
import { alphabetOf } from '../../../src/textReader/letters/alphabet';
import type { GlyphReadings } from '../../../src/textReader/letters/glyphReadings';
import { learningPages } from '../../../src/textReader/letters/learningPages';

/** The readings of a font's glyphs, each letter read `times` times. */
const readings = (font: string, letters: Readonly<Record<number, Readonly<Record<string, number>>>>): GlyphReadings => new Map(Object.entries(letters).map(([gid, own]) => [`${font}|${gid}`, new Map(Object.entries(own))]));
/** The letters of `text`, numbered `shift` less than their codes. */
const row = (text: string, shift: number, times = 5): Record<number, Record<string, number>> => Object.fromEntries([...text].map((char) => [char.charCodeAt(0) - shift, { [char]: times }]));

describe('the letters of a font that says none', () => {
  it('are told by their numbers once the others agree, one seldom seen and one the recogniser always mistakes', () => {
    const alphabet = alphabetOf(readings('Serif', { ...row('ABCDEFGHIKLMNOPRS', 31), ...row('T', 31, 0), 53: { C: 6 }, 43: { I: 1 } }));
    expect([alphabet.get('Serif|53'), alphabet.get('Serif|43')]).toEqual([{ text: 'C', sure: false }, { text: 'J', sure: true }]);
    expect(alphabetOf(readings('Serif', { ...row('ABCDEFGHIKLMNOPRSUVW', 31), 53: { C: 6 } })).get('Serif|53')).toEqual({ text: 'T', sure: true });
  });

  it('are never told by a row beyond the last glyph that proves it: a font may hold only the letters used', () => {
    // The capitals A to Y follow each other, then come the small letters.
    const alphabet = alphabetOf(readings('Sans', { ...row('ABCDEFGHIJKLMNOPQRSTUVWXY', 41), 49: { a: 1414 } }));
    expect(alphabet.get('Sans|49')).toEqual({ text: 'a', sure: true });
  });

  it('are unsure for a bullet read as the plus the font has, a glyph seldom read, one in dispute, and an ornament', () => {
    const alphabet = alphabetOf(readings('Sans', { 9: { '+': 40 }, 4: { '+': 18 }, 7: { 8: 2 }, 3: { 5: 9, 6: 6 }, 2: { '>': 30 }, 5: { ii: 81 } }));
    expect(Object.fromEntries([...alphabet].map(([id, { sure }]) => [id, sure]))).toEqual({ 'Sans|9': true, 'Sans|4': false, 'Sans|7': false, 'Sans|3': false, 'Sans|2': false, 'Sans|5': false });
  });

  it('are sure for figures seldom read where another font of the book is numbered alike', () => {
    const italic = { ...row('abcdef', 31), 494: { 2: 1 } };
    expect(alphabetOf(new Map([...readings('Serif', { ...row('abcdefgh', 31), 494: { 2: 60 } }), ...readings('Italic', italic)])).get('Italic|494')).toEqual({ text: '2', sure: true });
    expect(alphabetOf(new Map([...readings('Serif', { 494: { 2: 60 } }), ...readings('Italic', italic)])).get('Italic|494')?.sure).toBe(false);
  });
});

it('learns from a few pages on which every glyph stands often enough, and from one asked for that has another', () => {
  const counts = new Map(Array.from({ length: 40 }, (_, page) => [page, new Map([['a', 9], ...(page === 30 ? [['q', 9] as const] : []), ...(page === 7 ? [['7', 1] as const] : [])])] as const));
  const chosen = learningPages(counts, []);
  expect(chosen).toContain(30);
  expect(chosen.length).toBeLessThan(4);
  expect(learningPages(new Map([...counts].map(([page, own]) => [page, page === 7 ? own : new Map([['a', 9]])] as const)), [7])).toContain(7);
});
