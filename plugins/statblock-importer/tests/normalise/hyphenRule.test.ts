import { describe, expect, it } from 'vitest';
import { countWordForms, decideHyphen, lineEndBreak } from '../../src/normalise/hyphenRule';

describe('the book-level hyphen rule', () => {
  it('finds a word broken at the end of a line', () => {
    expect(lineEndBreak('carry their fire-', 'proof lanterns')).toEqual({ left: 'fire', right: 'proof', soft: false });
    expect(lineEndBreak('a long shad­', 'owed path')).toEqual({ left: 'shad', right: 'owed', soft: true });
    expect(lineEndBreak('ends with a dash -', 'next')).toBeNull();
    expect(lineEndBreak('Spirit-', 'Bound')).toBeNull();
  });

  it('keeps hyphens the book writes, closes words it writes closed up, and flags the rest', () => {
    const counts = new Map<string, number>();
    countWordForms('Every fire-proof lantern on the shadowed path.', counts);
    expect(decideHyphen({ left: 'Fire', right: 'proof', soft: false }, counts)).toBe('keep');
    expect(decideHyphen({ left: 'shad', right: 'owed', soft: false }, counts)).toBe('join');
    expect(decideHyphen({ left: 'moon', right: 'lit', soft: false }, counts)).toBe('unsure');
    countWordForms('a fireproof box', counts);
    expect(decideHyphen({ left: 'fire', right: 'proof', soft: false }, counts)).toBe('unsure');
  });

  it('always breaks at a soft hyphen, and lets the GM decide a word', () => {
    const counts = new Map([['moon-lit', 2]]);
    expect(decideHyphen({ left: 'moon', right: 'lit', soft: true }, new Map())).toBe('join');
    expect(decideHyphen({ left: 'moon', right: 'lit', soft: false }, counts, [{ word: 'moonlit', keep: false }])).toBe('join');
  });
});
