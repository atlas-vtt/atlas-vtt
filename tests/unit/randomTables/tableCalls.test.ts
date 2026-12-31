import { describe, expect, it } from 'vitest';
import { drawCall } from '../../../src/app/randomTables/callDraws';
import { tablesOfNote } from '../../../src/app/randomTables/noteTables';
import { parseTableCall, type TableCall } from '../../../src/app/randomTables/tableCalls';
import type { RandomTable } from '../../../src/app/randomTables/tableModel';
import { parseFormula, type ParsedFormula } from '../../../src/app/tools/parseFormula';
import { seededRandom } from '../library/fakeSync';

/** The terms of a formula, to compare a parsed option with the formula it was written as. */
const terms = (formula: ParsedFormula | undefined): unknown => formula?.terms;
/** A call that asks for nothing but a plain roll of its link. */
const plain = (link: string): TableCall => ({ link, target: link, unique: false });
const formula = (text: string): ParsedFormula => {
  const parsed = parseFormula(text);
  if (!parsed.ok) throw new Error(`Not a formula: ${text}`);
  return parsed;
};

describe('a call written in a link', () => {
  it('takes a count before " x " off the table name', () => {
    const call = parseTableCall('1d5+3 x Gems');
    expect(call.target).toBe('Gems');
    expect(call.link).toBe('1d5+3 x Gems');
    expect(terms(call.times)).toEqual(terms(formula('1d5+3')));
    expect(parseTableCall('2 × Magic Items II').target).toBe('Magic Items II');
  });

  it('takes a signed modifier off the end of the name', () => {
    expect(parseTableCall('Storm +2')).toMatchObject({ target: 'Storm' });
    expect(terms(parseTableCall('Storm +2').modifier)).toEqual(terms(formula('+2')));
    expect(terms(parseTableCall('3 x Storm -1d4').modifier)).toEqual(terms(formula('-1d4')));
  });

  it('leaves names that only look like counts or modifiers whole', () => {
    for (const name of ['Magic Items II', 'Box of Gems', 'Treasure - Gems', 'Hits +two', 'Treasure#Gems']) {
      expect(parseTableCall(name)).toEqual(plain(name));
    }
  });

  it('reads options after pipes', () => {
    const call = parseTableCall('3 x Gifts | unique | sep=" and " | col=Plate | at=12 | roll=1d10');
    expect(call).toMatchObject({ target: 'Gifts', unique: true, separator: ' and ', column: 'Plate' });
    expect(terms(call.at)).toEqual(terms(formula('12')));
    expect(terms(call.roll)).toEqual(terms(formula('1d10')));
    expect(parseTableCall('Storm|sep=\\n').separator).toBe('\n');
  });

  it('takes the count and the modifier as options too, so the link stays one Obsidian resolves', () => {
    const call = parseTableCall('Gems|times=1d4|mod=-1');
    expect(call.link).toBe('Gems');
    expect(call.target).toBe('Gems');
    expect(terms(call.times)).toEqual(terms(formula('1d4')));
    expect(terms(call.modifier)).toEqual(terms(formula('-1')));
  });

  it('reads anything else after a pipe as the link\'s alias, options and all', () => {
    expect(parseTableCall('Gems|some gems')).toEqual(plain('Gems'));
    expect(parseTableCall('Gems|unique|a few')).toEqual(plain('Gems'));
    expect(parseTableCall('Gems|times=lots')).toEqual(plain('Gems'));
  });

  it('reads the link\'s own text as a name when asked to', () => {
    const call = parseTableCall('2 x Gems|unique', { head: false });
    expect(call.target).toBe('2 x Gems');
    expect(call.times).toBeUndefined();
    expect(call.unique).toBe(true);
  });
});

const tableOf = (markdown: string): RandomTable => tablesOfNote(markdown, 'T').tables[0]!;
const D6 = tableOf('| d6 | Result | Plate |\n| --- | --- | --- |\n| 1 | one | I |\n| 2 | two | II |\n| 3 | three | III |\n| 4 | four | IV |\n| 5 | five | V |\n| 6 | six | VI |\n');
const names = (draws: ReturnType<typeof drawCall>): string[] => draws.map((draw) => draw.row?.cells[0] ?? '-');

describe('the rows a call draws', () => {
  it('reads the nearest row for totals past either end', () => {
    const up = drawCall(D6, { count: 20, unique: false, random: seededRandom(3), modifier: formula('+10') });
    expect(new Set(names(up))).toEqual(new Set(['six']));
    expect(up[0]!.roll!.total).toBeGreaterThanOrEqual(11);
    const down = drawCall(D6, { count: 20, unique: false, random: seededRandom(3), modifier: formula('-10') });
    expect(new Set(names(down))).toEqual(new Set(['one']));
  });

  it('shifts the odds by the modifier and keeps them within the table', () => {
    const seen = new Set(names(drawCall(D6, { count: 50, unique: false, random: seededRandom(5), modifier: formula('+3') })));
    expect(seen).toEqual(new Set(['four', 'five', 'six']));
  });

  it('reads the row for a number without rolling', () => {
    expect(names(drawCall(D6, { count: 3, unique: false, random: seededRandom(1), at: formula('4') }))).toEqual(['four', 'four', 'four']);
    expect(names(drawCall(D6, { count: 3, unique: true, random: seededRandom(1), at: formula('4') }))).toEqual(['four']);
  });

  it('rolls other dice than the table\'s own', () => {
    const seen = new Set(names(drawCall(D6, { count: 40, unique: false, random: seededRandom(2), roll: formula('1d2') })));
    expect(seen).toEqual(new Set(['one', 'two']));
  });

  it('reads a table without a roll column by row number', () => {
    const list = tableOf('| Gift |\n| --- |\n| a |\n| b |\n| c |\n');
    expect(names(drawCall(list, { count: 1, unique: false, random: seededRandom(1), at: formula('2') }))).toEqual(['b']);
    expect(names(drawCall(list, { count: 1, unique: false, random: seededRandom(1), at: formula('9') }))).toEqual(['c']);
  });

  it('never draws a row twice with unique, and stops when the table is spent', () => {
    const all = names(drawCall(D6, { count: 10, unique: true, random: seededRandom(4), modifier: formula('+0') }));
    expect(all.length).toBeLessThanOrEqual(6);
    expect(new Set(all).size).toBe(all.length);
    const plain = names(drawCall(D6, { count: 10, unique: true, random: seededRandom(4) }));
    expect(plain.sort()).toEqual(['five', 'four', 'one', 'six', 'three', 'two']);
  });
});
