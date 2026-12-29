import { describe, expect, it } from 'vitest';
import { readSchema } from '../../src/bookSchema/bookSchema';
import type { SchemaItem } from '../../src/bookSchema/schemaTypes';
import { printDoubts } from '../../src/ownSchema/printDoubts';
import { framed, noGlyphs, plain, printed, type Set } from './printedPage';

/** One statblock set in two halves side by side, its lines justified. */

const LEFT = 50;
const WIDTH = 220;
const SIZE = 10;

/** The words of a line over the whole width, as justified text stands. */
function justified(text: string, x: number, y: number): Set {
  const words = text.split(' ');
  const letters = words.reduce((sum, word) => sum + (word.length * SIZE) / 2, 0);
  const gap = (WIDTH - letters) / (words.length - 1);
  let at = x;
  return { x, y, runs: words.map((word) => {
    const run = { ...plain(word), at };
    at += (word.length * SIZE) / 2 + gap;
    return run;
  }) };
}

const HALVES = [
  ['Old Tusk: CR 3; Large beast (Wild,', 'Loner); HD 8d8+24; hp 76; Spd 40 ft,', 'swim 30 ft; AC 21 (touch 13, flat 18);', 'Atk +13 melee (1d8+5, tusk); SA Charge,', 'trample; SQ Scent, thick hide, night eyes'],
  ['Skills: Listen +9, Spot +9, Swim +11,', 'Hide -2, Survival +7 (+9 in the marsh', 'where it was born); Feats: Alertness,', 'Iron Will, Run; Gear: a broken spear in', 'its back that nobody has claimed so far'],
] as const;
const said = [...HALVES[0], ...HALVES[1]].join(' ');

function read(gap: number, more: readonly string[] = []): SchemaItem[] {
  const lines = HALVES.flatMap((half, at) => [...half, ...more.slice(at, at + 1)].map((text, row) => justified(text, LEFT + at * (WIDTH + gap), 50 + 12 * row)));
  const { blocks } = readSchema(printed(lines), [framed({ page: 0, rect: [40, 45, 560, 125] })], noGlyphs);
  return [...(blocks[0]?.items ?? [])];
}
const letters = (text: string): string => text.replace(/[^\p{L}\d]/gu, '');
const textOf = (items: readonly SchemaItem[]): string => letters(items.map((item) => `${item.label ?? ''}${item.value}`).join(''));

describe('a statblock set in two halves', () => {
  it.each([14, 9, 5])('is read one half after the other, a bracket behind its name closing on the next line, %d points between them', (gap) => {
    const items = read(gap);
    expect(items[0]?.value).toBe('Old Tusk');
    expect(textOf(items)).toBe(letters(said));
  });

  it('is told by where the lines of the second half begin when the gap is like any other', () => {
    expect(textOf(read(3, ['old bones and a rusted chain by the den.', 'and a bell that none of them ever heard.']))).toBe(letters([...HALVES[0], 'old bones and a rusted chain by the den.', ...HALVES[1], 'and a bell that none of them ever heard.'].join(' ')));
  });

  it('is as it is printed and sure of nothing where too few lines tell the halves apart', () => {
    const [, ...items] = read(3);
    expect(items.map(({ value }) => letters(value)).at(-1)).toBe(letters(`${HALVES[0][4]} ${HALVES[1][4]}`));
    expect(items.every(({ doubt }) => doubt !== null)).toBe(true);
    expect(printDoubts(items.slice(1).map(({ doubt }) => ({ path: 'line', reason: doubt ?? '' }))).map(({ flag }) => flag)).toEqual(items.slice(1).map(() => 'print-mixed:line'));
  });
});
