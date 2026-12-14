/**
 * Table rolls on the kinds of tables issue #924 names besides Sword World's power chart:
 * treasure hoards that roll on gem and magic item tables, a set number of times or a rolled
 * number, attack tables that lead to critical tables, and tables of plain text.
 */
import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { DiceTool, type DiceRollInputs } from '../../src/app/tools/DiceTool';
import { tableCalls } from '../../src/app/tools/tableRolls/tableCalls';
import type { TableLookups } from '../../src/app/tools/tableRolls/tableDiceRoll';
import type { DiceRules } from '../../src/app/types/diceRulesTypes';

const twoD6: DiceRules = { defaultRoll: '2d6', crit: 'natural' };

/** Inputs whose dice show `[value, sides]` in order: a d100 showing 37 is `[37, 100]`. */
function dice(...faces: [number, number][]): DiceRollInputs {
  const queue = [...faces];
  const random = (): number => {
    const [value, sides] = queue.shift() ?? [1, 6];
    return (value - 0.5) / sides;
  };
  return { random, rollId: () => 'roll', roller: () => 'GM', onFormulaError: vi.fn() };
}

const roll = (formula: string, lookups: TableLookups, inputs: DiceRollInputs): ReturnType<DiceTool['rollDice']> =>
  new DiceTool(new EventEmitter(), () => twoD6, inputs).rollDice(formula, undefined, undefined, { lookups });

/** A treasure type's tables: gems by d100 class, each class's value on a d4, and magic items on a d100. */
const TREASURE: TableLookups = {
  gems: {
    '01-50': '=table(gem_ornamental, dice=1d4)',
    '51-90': '=table(gem_semiprecious, dice=1d4)',
    '91-99': '=table(gem_fancy, dice=1d4)',
    '00': '=5000',
  },
  gem_ornamental: { 1: '10', 2: '10', 3: '25', 4: '25' },
  gem_semiprecious: { 1: '50', 2: '50', 3: '100', 4: '100' },
  gem_fancy: { 1: '100', 2: '500', 3: '500', 4: '1000' },
  magic_ii: { '01-40': 'Potion of healing', '41-70': 'Scroll of protection', '71-00': 'Ring of warmth' },
};

describe('a treasure hoard', () => {
  const HOARD = '2d10 * 10 + 4d100 + table(gems, times=1d5+3, dice=1d100) + table(magic_ii, times=1d2, dice=1d100)';

  it('adds coins to 4–8 gems, each valued on its class\'s own table, and lists the magic items', () => {
    const result = roll(HOARD, TREASURE, dice(
      [2, 5], // 1d5+3: five gems
      [10, 100], [3, 4], // ornamental, 25
      [60, 100], [1, 4], // semiprecious, 50
      [95, 100], [4, 4], // fancy, 1000
      [100, 100], // 00: 5000
      [30, 100], [1, 4], // ornamental, 10
      [2, 2], // 1d2: two magic items
      [40, 100], [75, 100], // a potion and a ring
      [3, 10], [7, 10], // 2d10 * 10 gold
      [50, 100], [50, 100], [50, 100], [50, 100], // 4d100 silver, added as it is (a table could price it in gold)
    ))!;
    const gems = 25 + 50 + 1000 + 5000 + 10;
    expect(result.total).toBe(gems + (3 + 7) * 10 + 200);
    const steps = result.tableSteps!;
    expect(steps.filter((step) => step.table === 'gems')).toHaveLength(5);
    expect(steps.filter((step) => step.depth === 1).map((step) => [step.table, step.value])).toEqual([
      ['gem_ornamental', 25], ['gem_semiprecious', 50], ['gem_fancy', 1000], ['gem_ornamental', 10],
    ]);
    expect(steps.filter((step) => step.table === 'magic_ii').map((step) => [step.row, step.text, step.value])).toEqual([
      ['40', 'Potion of healing', 0], ['75', 'Ring of warmth', 0],
    ]);
    expect(result.tableStopped).toBeUndefined();
  });

  it('throws every die it rolled: the counts, the tables\' and the coins\'', () => {
    const result = roll('table(gems, times=2, dice=1d100)', TREASURE, dice([5, 100], [1, 4], [100, 100]))!;
    expect(result.rolls.map((die) => die.value)).toEqual([5, 1, 100]);
    expect(result.total).toBe(10 + 5000);
  });

  it('rolls nothing on a table where its count comes to nothing', () => {
    const result = roll('3 + table(magic_ii, times=1d2-1, dice=1d100)', TREASURE, dice([1, 2]))!;
    expect(result.total).toBe(3);
    expect(result.tableSteps).toEqual([]);
  });

  it('stops a count past the rolls limit and says so', () => {
    const result = roll('table(gem_ornamental, times=100, dice=1d4)', TREASURE, dice())!;
    expect(result.tableStopped).toBe('rolls');
    expect(result.tableSteps!.length).toBeLessThan(100);
  });
});

describe('an attack table that leads to a critical table', () => {
  /** A d100 attack: hits by the range, and from 96 a critical rolled on its own table, its hits added. */
  const ATTACK: TableLookups = {
    broadsword: { '01-20': '0', '21-60': '=$roll / 10', '61-95': '=$roll / 5', '96-00': '=12 + table(slash_crit, dice=1d100)' },
    slash_crit: { '01-50': '=3', '51-90': '=6', '91-00': 'Severs the arm; the foe drops' },
  };

  it('reads the hits of the range the attack falls in', () => {
    expect(roll('table(broadsword, dice=1d100)', ATTACK, dice([10, 100]))!.total).toBe(0);
    expect(roll('table(broadsword, dice=1d100)', ATTACK, dice([40, 100]))!.total).toBe(4);
    expect(roll('table(broadsword, dice=1d100) + 2', ATTACK, dice([80, 100]))!.total).toBe(16 + 2);
  });

  it('rolls the critical where the attack reaches it, and shows a text result in the log', () => {
    const hit = roll('table(broadsword, dice=1d100)', ATTACK, dice([97, 100], [70, 100]))!;
    expect(hit.total).toBe(12 + 6);
    const severed = roll('table(broadsword, dice=1d100)', ATTACK, dice([99, 100], [100, 100]))!;
    expect(severed.total).toBe(12);
    expect(severed.tableSteps!.map((step) => [step.table, step.row, step.depth, step.text])).toEqual([
      ['broadsword', '99', 0, '=12 + table(slash_crit, dice=1d100)'],
      ['slash_crit', '100', 1, 'Severs the arm; the foe drops'],
    ]);
  });
});

describe('a table of text rolled on the template\'s dice', () => {
  /** A 2d6 reaction table, its rows written as books write them. */
  const REACTION: TableLookups = {
    reaction: { '5 or less': 'Hostile', '6-8': 'Uncertain', '9-11': 'Talkative', '12+': 'Friendly' },
  };

  it('reads each total in its range, open ends included, and adds nothing', () => {
    const rolled = (a: number, b: number): string | undefined =>
      roll('table(reaction)', REACTION, dice([a, 6], [b, 6]))!.tableSteps![0]!.text;
    expect(rolled(1, 1)).toBe('Hostile');
    expect(rolled(3, 4)).toBe('Uncertain');
    expect(rolled(5, 5)).toBe('Talkative');
    expect(rolled(6, 6)).toBe('Friendly');
    expect(roll('table(reaction)', REACTION, dice([6, 6], [6, 6]))!.total).toBe(0);
  });

  it('rolls twice where a row says to, each roll on its own', () => {
    const WANDERING: TableLookups = {
      wandering: { 1: '2', 2: '3', 3: '4', 4: '5', 5: '6', 6: '=table(wandering, times=2, dice=1d6)' },
    };
    const result = roll('table(wandering, dice=1d6)', WANDERING, dice([6, 6], [2, 6], [5, 6]))!;
    expect(result.total).toBe(3 + 6);
    expect(result.tableSteps!.map((step) => step.depth)).toEqual([0, 1, 1]);
  });
});

describe('the options of a table call', () => {
  it('takes times= and dice= in any order, after the key or without one', () => {
    expect(tableCalls('table(gems, times=1d5+3, dice=1d100)')).toMatchObject([{ name: 'gems', times: '1d5+3', dice: '1d100' }]);
    expect(tableCalls('table(p, 15, dice=3d6, crit=16)')).toMatchObject([{ name: 'p', key: '15', dice: '3d6', crit: 16 }]);
    expect(tableCalls('table(gems, times = 2 )')).toMatchObject([{ times: '2' }]);
  });

  it('is no call with an option twice, an option it does not know, or dice that throw none', () => {
    expect(tableCalls('table(gems, times=2, times=3)')).toEqual([]);
    expect(tableCalls('table(gems, sep=2)')).toEqual([]);
    expect(tableCalls('table(gems, dice=4)')).toEqual([]);
    expect(tableCalls('table(gems, times=lots)')).toEqual([]);
  });
});
