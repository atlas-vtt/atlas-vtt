import { describe, expect, it } from 'vitest';
import type { Word } from '../../src/bookSchema/frameWords';
import { numbersIn } from '../../src/bookSchema/printedNumber';
import type { PrintedPlace, SchemaItem } from '../../src/bookSchema/schemaTypes';
import { changedNumbers } from '../../src/ownSchema/numberGuard';

/** The words of a line, each letter 5 wide, one space apart. */
function lineOf(text: string, y: number): Word[] {
  let x = 50;
  return text.split(' ').map((each) => {
    const word: Word = { text: each, x0: x, x1: x + 5 * each.length, y0: y, y1: y + 10, page: 0, line: y, symbol: false, spaced: true, hyphen: null, bold: false, italic: false, color: 0, face: 'Serif', size: 10 };
    x = word.x1 + 5;
    return word;
  });
}
const placeOf = (words: readonly Word[]): PrintedPlace[] => words.map((word) => ({ page: 0, rects: [[word.x0, word.y0, word.x1, word.y1]] }));
const item = (label: string | null, value: string): SchemaItem => ({ kind: 'value', property: 'label:any', label, value, parts: [], heading: null, doubt: null, places: [], numbers: numbersIn(`${label ?? ''} ${value}`) });

const quick = lineOf('Quick d10 - 1', 20);
const words = [...lineOf('Armour 14 (+2)', 0), ...quick];

describe('the numbers of a statblock as it is written', () => {
  const items = { scores: [item('STR', '16 (\u22121)')], gear: [item('Reach', '5/+2, 10 ft.')], entries: [item('Bite', '+4 to hit, 2d6 - 1')] };

  it('are the printed ones in whatever form a value is kept', () => {
    expect(changedNumbers({ fields: { scores: [16, -1], gear: '5/+2, 10 ft.', entries: [{ name: 'Bite', desc: '+4 to hit, 2d6 - 1' }] }, items: { ...items, entries: items.entries }, tokens: {}, words })).toEqual([]);
    expect(changedNumbers({ fields: { skills: [{ Climb: 4 }] }, items: { skills: [item(null, 'Climb +4')] }, tokens: {}, words }), 'a plus is the sheet\u2019s to show').toEqual([]);
  });

  it.each([
    ['a figure', { scores: [18, -1] }, 'scores'], ['a minus lost', { scores: [16, 1] }, 'scores'], ['a sign made a figure', { gear: '5/42, 10 ft.' }, 'gear'],
    ['a number left out', { gear: '5/+2 ft.' }, 'gear'], ['a minus inside dice', { entries: [{ name: 'Bite', desc: '+4 to hit, 2d6 1' }] }, 'entries'],
  ])('are told where one is another: %s', (_, changed, path) => {
    const fields = { scores: [16, -1], gear: '5/+2, 10 ft.', entries: [{ name: 'Bite', desc: '+4 to hit, 2d6 - 1' }], ...changed };
    expect(changedNumbers({ fields, items, tokens: {}, words })).toEqual([path]);
  });

  it('are a token\u2019s only with the sign its line prints before it', () => {
    const at = { initiative: placeOf(quick.slice(-1)), ac: placeOf(words.slice(1, 2)) };
    expect(changedNumbers({ fields: { initiative: 1, ac: 14 }, items: {}, tokens: at, words })).toEqual(['initiative']);
    expect(changedNumbers({ fields: { initiative: '-1', ac: 14 }, items: {}, tokens: { ...at, initiative: placeOf(quick.slice(-2)) }, words })).toEqual([]);
    expect(changedNumbers({ fields: { ac: 41 }, items: {}, tokens: at, words })).toEqual(['ac']);
  });
});
