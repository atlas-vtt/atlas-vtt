import { describe, expect, it } from 'vitest';
import { pageDice, type PageDiceHit } from '../../src/read/pageDice';
import type { TextLine } from '../../src/read/pageReferences';

/** Dice expressions detected in a page's text, their normalization, and strict false-positive refusals. */

const lines = (...texts: string[]): TextLine[] => {
  let first = 0;
  return texts.map((text) => {
    const line = { text, first };
    first += text.length;
    return line;
  });
};

const hits = (...texts: string[]): PageDiceHit[] => pageDice(lines(...texts));
const formulas = (...texts: string[]): string[] => hits(...texts).map((hit) => hit.formula);
const slices = (text: string): string[] => pageDice(lines(text)).map((hit) => text.slice(hit.from, hit.to));

describe('dice expressions in page text', () => {
  it('detects basic, uppercase, percent, fate, and chained dice with modifiers', () => {
    expect(formulas('Roll d12, d%, 3dF, 2D6 + 3, 1d8 − 1, 1d10 + 1d4 + 2, and 3d6×10.')).toEqual([
      'd12',
      'd%',
      '3df',
      '2d6+3',
      '1d8-1',
      '1d10+1d4+2',
      '3d6*10',
    ]);
    expect(formulas('Roll 4d6kh3, 4d6dl1, 2d6r1, 2d6!!, 1d10xo, 5d10cs>=8, 1d20+5 adv, and 1d20-2 dis.')).toEqual([
      '4d6kh3',
      '4d6dl1',
      '2d6r1',
      '2d6!!',
      '1d10xo',
      '5d10cs>=8',
      '1d20+5 adv',
      '1d20-2 dis',
    ]);
  });

  it('normalizes en-dash, minus sign, times sign, and unicode horizontal spaces', () => {
    expect(formulas('Take 1d8\u00a0–\u00a02 or 2d6\u2009+\u20094 or 1d6 / 2 damage.')).toEqual([
      '1d8-2',
      '2d6+4',
      '1d6/2',
    ]);
  });

  it('splits alternative weapon dice separated by a slash and stops before trailing prose dashes', () => {
    expect(formulas('Longsword (1d8/1d10), deals 2d6 - fire or 1d8 – slashing or 1d6—cold.')).toEqual([
      '1d8',
      '1d10',
      '2d6',
      '1d8',
      '1d6',
    ]);
    expect(slices('Deals 2d6 - fire and 1d8 – slashing.')).toEqual(['2d6', '1d8']);
  });

  it('returns exact page character offsets and preserves sentence punctuation outside the hit', () => {
    const line = 'Hit: 7 (2d6 + 3) fire damage, or d20!';
    expect(slices(line)).toEqual(['2d6 + 3', 'd20']);
    expect(hits(line)).toEqual([
      { formula: '2d6+3', text: '2d6 + 3', from: 8, to: 15 },
      { formula: 'd20', text: 'd20', from: 33, to: 36 },
    ]);
  });

  it('joins across a line break only when an operator continues onto the next line', () => {
    expect(hits('Deals 2d6 +', '3 fire damage')).toEqual([
      { formula: '2d6+3', text: '2d6 + 3', from: 6, to: 12 },
    ]);
    expect(hits('Deals 1d8 −', '1 cold damage')).toEqual([
      { formula: '1d8-1', text: '1d8 − 1', from: 6, to: 12 },
    ]);
    // Table cells or adjacent lines without a trailing operator stay separate.
    expect(formulas('Damage 2d6', '3 Goblin')).toEqual(['2d6']);
    expect(formulas('Damage 2d6', '+4 to hit')).toEqual(['2d6']);
  });

  it('refuses bare modifiers, embedded words, out-of-bounds dice, decimals, and division by zero', () => {
    expect(formulas(
      '+4 to hit, -2 penalty, −3, +12',
      '3d, 2d, 3D, 5e, id6, ad10, x2d6',
      '2d6ft, 1d20th, 1d8hp',
      'd0, d1, d06, 0d6, 01d6, 101d6, d1001, d2024',
      '2d6.5, 1.2d6',
      '100d1000',
    )).toEqual(['100d1000']);
    // Invalid trailing operand stops cleanly at the valid die prefix.
    expect(formulas('1d6 / 0 and 2d6 + 3ft and 2d6 + 1.5')).toEqual(['1d6', '2d6', '2d6']);
  });
});
