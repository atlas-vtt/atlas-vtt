import { describe, expect, it } from 'vitest';
import { keptChars, LIGATURE_GAP_EM } from '../../src/normalise/spanJoin';

/** Quads for `text` set left to right: each glyph `advance` wide, spaces `spaceWidth`, with `gaps` added after given indices. */
function quads(text: string, advance: number, spaceWidth: number, gaps: Readonly<Record<number, number>> = {}): Float32Array {
  const values: number[] = [];
  let x = 0;
  [...text].forEach((char, index) => {
    const width = char === ' ' ? spaceWidth : advance;
    values.push(x, 0, x + width, 0, x, 10, x + width, 10);
    x += width + (gaps[index] ?? 0);
  });
  return Float32Array.from(values);
}

describe('ligature splits', () => {
  it('drops the spaces MuPDF puts into a word broken at a ligature', () => {
    const text = 'Diffi  culty';
    const kept = keptChars(text, quads(text, 4, 0), 0, 8);
    expect(kept.map((index) => text[index]).join('')).toBe('Difficulty');
  });

  it('keeps real word spaces and spaces next to punctuation', () => {
    const text = 'Pack Tactics: 12';
    const kept = keptChars(text, quads(text, 4, LIGATURE_GAP_EM * 8 * 1.6), 0, 8);
    expect(kept.map((index) => text[index]).join('')).toBe(text);
  });

  it.each([['of a line set tight to fit', 0.6], ['of a tracked heading, whose letters overlap', -0.6]])('keeps the word spaces %s', (_, space) => {
    const text = 'spells and it takes';
    const kept = keptChars(text, quads(text, 4, space), 0, 8);
    expect(kept.map((index) => text[index]).join('')).toBe(text);
  });

  it('reads quads from the span’s place in the page', () => {
    const before = 'ab';
    const text = 'fl ying';
    const all = quads(before + text, 4, 0);
    expect(keptChars(text, all, before.length, 8).map((index) => text[index]).join('')).toBe('flying');
  });
});
