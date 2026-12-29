import { describe, expect, it } from 'vitest';
import { onlyNumber } from '../../src/bookSchema/numberText';
import { SIGN_UNCLEAR, signedNumberAt, typedNumber } from '../../src/bookSchema/printedNumber';

/** The number a printed line has at a place, with its sign, over the forms books print one in. */

const MINUSES = ['-', '\u2212', '\u2013', '\u2010', '\u2011'];
const last = (text: string): number => /\d+\D*$/.exec(text)?.index ?? 0;

describe('the sign before a number', () => {
  it('is kept wherever it can only be the number\u2019s, with a space between them or without', () => {
    for (const lead of ['', 'Initiative ', 'Init: ', 'd10', 'd10 ', '2d6 ', '(', '5/', 'Speed 5, ', 'Quick 10 ']) for (const number of ['1', '12']) {
      expect(signedNumberAt(`${lead}+${number}`, lead.length + 1).value, `${lead}+${number}`).toBe(`+${number}`);
      expect(signedNumberAt(`${lead}+ ${number}`, lead.length + 2).value, `${lead}+ ${number}`).toBe(`+${number}`);
      for (const minus of MINUSES) expect(signedNumberAt(`${lead}${minus}${number}`, lead.length + 1).value, `${lead}${minus}${number}`).toBe(`${minus}${number}`);
    }
    for (const lead of ['d10 ', '3d6 ', 'Init: ', '(']) for (const minus of MINUSES) expect(signedNumberAt(`${lead}${minus} 1`, lead.length + 2).value, `${lead}${minus} 1`).toBe(`${minus}1`);
  });

  it('leaves the number open where a dash may be a range\u2019s, a list\u2019s or stand between a name and its value', () => {
    for (const text of ['10 - 1', '3-5', '10\u20131', 'Armour - 1', 'Armour \u2013 1', '- 1', 'Armour-1', '\u00b11']) expect(signedNumberAt(text, last(text)), text).toEqual({ value: null, doubt: SIGN_UNCLEAR });
    expect(signedNumberAt('3-5', 0), 'the first of a range is none either').toEqual({ value: null, doubt: SIGN_UNCLEAR });
  });

  it('is the number\u2019s once the user marks it with it', () => {
    expect(signedNumberAt('Armour - 1', 9, true).value).toBe('-1');
  });

  it('never makes a number another: what it gives stands in the line, sign and figures, or nothing does', () => {
    // Every lead, sign, space and number books combine, without one lost silently.
    const kept: string[] = [];
    for (const lead of ['', 'Armour ', 'Armour', 'Armour: ', 'd10 ', 'd10', '10 ', '10', '2d8+', '(', '5/', 'x; ', '\u2022 ']) for (const sign of ['', '+', '\u00b1', '\u2014', ...MINUSES]) for (const space of ['', ' ', '  ']) for (const number of ['1', '14', '2d6', 'd4']) {
      const text = `${lead}${sign}${space}${number}`;
      const { value } = signedNumberAt(text, text.length - number.length);
      if (value === null) continue;
      kept.push(text);
      expect(value.endsWith(number), text).toBe(true);
      expect(value.slice(0, -number.length), text).toBe(sign === '\u2014' ? '' : sign || (lead === '2d8+' ? '+' : ''));
    }
    expect(kept.length).toBeGreaterThan(200);
  });
});

it('takes what is added to dice with them', () => {
  expect(signedNumberAt('Initiative d10 - 1', 11).value).toBe('d10-1');
  expect(signedNumberAt('2d8 + 3 fire', 0).value).toBe('2d8+3');
});

it('reads a value with what the line prints before it', () => {
  expect([onlyNumber('- 1', 'Armour'), onlyNumber('1', 'Armour -'), onlyNumber('\u22121', 'Armour'), onlyNumber('1', 'Armour')].map(({ value }) => value)).toEqual([null, null, '\u22121', '1']);
});

it('takes a number as it is typed, without the spaces in it', () => {
  expect([typedNumber(' - 1 '), typedNumber('d10 - 1'), typedNumber('12'), typedNumber('1 or 2'), typedNumber('see text')]).toEqual(['-1', 'd10-1', '12', '1 or 2', 'see text']);
});
