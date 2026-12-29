import { describe, expect, it } from 'vitest';
import { readSchema } from '../../src/bookSchema/bookSchema';
import { averageOf, onlyNumber } from '../../src/bookSchema/numberText';
import { BEASTS, beastPage, noGlyphs, printed, type Beast } from './printedPage';

const tokens = (beasts: readonly Beast[]) => {
  const { lines, frames } = beastPage(beasts);
  return readSchema(printed(lines), frames, noGlyphs).tokens;
};
const withFirst = (change: Partial<Beast>): Beast[] => BEASTS.map((beast, at) => (at === 0 ? { ...beast, ...change } : beast));

describe('the number a value says', () => {
  it.each([
    ['13', '13'], ['+2', '+2'], ['\u22122', '\u22122'], ['13 (3d8)', '13'], ['17 natural', '17'], ['3, immune to fire', '3'], ['-d2', '-d2'], ['2d8 + 3', '2d8+3'], ['5[14]', '5'],
    ['16 with a shield, else 14', null], ['8/12', null], ['8+6', null], ['as leather', null], ['1/2', null], ['1,200', null], ['', null],
  ])('%s: %s', (text, number) => {
    expect(onlyNumber(text).value).toBe(number);
  });

  it('knows what dice come to, with their sign', () => {
    expect([averageOf('4d8 + 8'), averageOf('4d8 \u2212 8'), averageOf('d6'), averageOf('hide')]).toEqual([26, 10, 3, null]);
  });
});

describe('what a token takes', () => {
  it('reads hit points and armour, with the place they stand on', () => {
    const [first] = tokens(BEASTS);
    expect(first?.['hit-points']).toMatchObject({ value: '9', label: 'Hit Points', doubt: null });
    expect(first?.armour).toMatchObject({ value: '13', label: 'Armour', doubt: null });
    expect(first?.['hit-points']?.places).toEqual([{ page: 0, rects: [[50, 80, 140, 90]] }]);
    expect(first?.initiative).toBeUndefined();
  });

  it('gives nothing where two numbers stand under the label', () => {
    expect(tokens(withFirst({ armour: '16 with a shield, else 14' }))[0]?.armour).toMatchObject({ value: null, doubt: 'no single number' });
  });

  it('gives nothing where the number disagrees with its dice as in no other statblock', () => {
    expect(tokens(withFirst({ hits: '19 (2d8)' }))[0]?.['hit-points']).toMatchObject({ value: null });
    expect(tokens(withFirst({ hits: '19 (2d8)' }))[1]?.['hit-points']).toMatchObject({ value: '13' });
  });
});
