import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { DiceTool, type DiceRollInputs } from '../../src/app/tools/DiceTool';
import { isRollFormula, rollPieces } from '../../src/app/tools/textRolls';
import { splitDiceSegments, STATBLOCK_TEXT } from '../../src/app/services/statblockDiceText';
import { tableCalls } from '../../src/app/tools/tableRolls/tableCalls';
import { TABLE_ROLL_LIMITS } from '../../src/app/tools/tableRolls/rollTableFormula';
import type { TableLookups } from '../../src/app/tools/tableRolls/tableDiceRoll';
import type { DiceRules } from '../../src/app/types/diceRulesTypes';

const twoD6: DiceRules = { defaultRoll: '2d6', crit: 'natural' };

/** Inputs whose dice show `faces` in order, then 1s. */
function inputs(...faces: number[]): DiceRollInputs {
  const queue = [...faces];
  return { random: () => ((queue.shift() ?? 1) - 0.5) / 6, rollId: () => 'roll', roller: () => 'GM', onFormulaError: vi.fn() };
}

/** Power 15 of a Sword World style damage chart, one lookup per 2d6 total, keyed by power. */
const POWER: TableLookups = {
  p3: { 15: '1' }, p4: { 15: '2' }, p5: { 15: '3' }, p6: { 15: '3' }, p7: { 15: '4' },
  p8: { 15: '5' }, p9: { 15: '6' }, p10: { 15: '6' }, p11: { 15: '7' }, p12: { 15: '8' },
};

const roll = (formula: string, lookups: TableLookups, dice: DiceRollInputs): ReturnType<DiceTool['rollDice']> =>
  new DiceTool(new EventEmitter(), () => twoD6, dice).rollDice(formula, undefined, undefined, { lookups });

describe('table calls in a formula', () => {
  it('reads the name, the key and the crit', () => {
    expect(tableCalls('table(p, 15, crit=10) + 4')).toMatchObject([{ name: 'p', key: '15', crit: 10, at: 0, end: 21 }]);
    expect(tableCalls('table(xp)')).toMatchObject([{ name: 'xp' }]);
    expect(tableCalls('table(xp)')[0]).not.toHaveProperty('key');
    expect(tableCalls('table(hits, crit=9)')).toMatchObject([{ name: 'hits', crit: 9 }]);
  });

  it('is no call inside a word or without its bracket', () => {
    expect(tableCalls('mytable(p, 15)')).toEqual([]);
    expect(tableCalls('table p 15')).toEqual([]);
  });
});

describe('a roll on lookup tables', () => {
  it('adds the bonus to the cell for the total, not to the dice', () => {
    const result = roll('table(p, 15) + 4', POWER, inputs(2, 3))!;
    expect(result.total).toBe(3 + 4);
    expect(result.rolls.map((die) => die.value)).toEqual([2, 3]);
    expect(result.linear).toBe(false);
    expect(result.tableSteps).toEqual([{ table: 'p5', row: '15', total: 5, value: 3, depth: 0 }]);
  });

  it('rolls again while the dice reach the crit, adding the bonus once', () => {
    const result = roll('table(p, 15, crit=10) + 4', POWER, inputs(5, 5, 6, 6, 3, 4))!;
    expect(result.tableSteps!.map((step) => [step.total, step.value, step.crit === true])).toEqual([
      [10, 6, false], [12, 8, true], [7, 4, true],
    ]);
    expect(result.total).toBe(6 + 8 + 4 + 4);
    expect(result.rolls).toHaveLength(6);
  });

  it('reads a one-key lookup at the total', () => {
    const result = roll('table(reaction)', { reaction: { 7: 'wary', 8: '2' } }, inputs(4, 4))!;
    expect(result.total).toBe(2);
    expect(result.tableSteps![0]).toMatchObject({ table: 'reaction', row: '8' });
  });

  it('rolls a formula cell in turn, with $roll and nested calls', () => {
    const lookups: TableLookups = {
      attack: { 9: '=12 + table(crit)', 10: '=$roll * 2' },
      crit: { 4: '3' },
    };
    const nested = roll('table(attack)', lookups, inputs(4, 5, 1, 3))!;
    expect(nested.total).toBe(15);
    expect(nested.tableSteps!.map((step) => [step.table, step.depth, step.value])).toEqual([['attack', 0, 15], ['crit', 1, 3]]);
    expect(roll('table(attack)', lookups, inputs(4, 6))!.total).toBe(20);
  });

  it('gives nothing for a missing row or a text cell, and says which', () => {
    const result = roll('table(p, 99) + table(notes)', { ...POWER, notes: { 7: 'Fumble: drop your weapon' } }, inputs(1, 2, 3, 4))!;
    expect(result.total).toBe(0);
    expect(result.tableSteps).toMatchObject([
      { table: 'p3', row: '99', missing: true, value: 0 },
      { table: 'notes', row: '7', text: 'Fumble: drop your weapon', value: 0 },
    ]);
  });

  it('stops a table that calls itself instead of hanging', () => {
    const result = roll('table(loop)', { loop: Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => [n, '=1 + table(loop)'])) }, inputs())!;
    expect(result.tableStopped).toBe('depth');
    expect(result.total).toBe(TABLE_ROLL_LIMITS.depth);
    const endless = roll('table(p, 15, crit=2) + 4', POWER, inputs())!;
    expect(endless.tableStopped).toBe('rolls');
    expect(endless.tableSteps).toHaveLength(TABLE_ROLL_LIMITS.rolls);
  });

  it('refuses a formula the parser cannot read around its calls, before rolling', () => {
    const dice = inputs(3, 3);
    const random = vi.spyOn(dice, 'random');
    expect(roll('table(p, 15) + +', POWER, dice)).toBeNull();
    expect(dice.onFormulaError).toHaveBeenCalledWith({ ok: false, code: 'syntax' });
    expect(random).not.toHaveBeenCalled();
    expect(new DiceTool(new EventEmitter(), () => twoD6, dice).checkRoll('table(p, 15) + 4', { lookups: POWER })).toBeNull();
  });

  it('is an ordinary formula error without lookup tables', () => {
    const dice = inputs(3, 3);
    expect(new DiceTool(new EventEmitter(), () => twoD6, dice).rollDice('table(p, 15) + 4')).toBeNull();
    expect(dice.onFormulaError).toHaveBeenCalled();
  });
});

describe('a table roll written in a statblock', () => {
  it('links the call and what is added to it', () => {
    const pieces = rollPieces('Damage: table(p, 15, crit=10) + 4 on a hit', STATBLOCK_TEXT);
    expect(pieces.filter((piece) => piece.formula !== null)).toEqual([
      { text: 'table(p, 15, crit=10) + 4', formula: 'table(p,15,crit=10)+4' },
    ]);
    expect(splitDiceSegments('table(xp)', STATBLOCK_TEXT)).toEqual([{ text: 'table(xp)', dice: true }]);
  });

  it('links only what the parser reads, as it does for dice', () => {
    const links = (text: string): (string | null)[] => rollPieces(text, STATBLOCK_TEXT).map((piece) => piece.formula);
    expect(links('table(p, 15) + + 4')).toEqual(['table(p,15)', null]);
    expect(links('2d6 + + 4')).toEqual(['2d6', null]);
  });
});

describe('a table call anywhere else', () => {
  it('is no roll in a note, which has no lookup tables', () => {
    expect(rollPieces('See table(p, 15) + 4 and roll 2d6')).toEqual([
      { text: 'See table(p, 15) + 4 and roll ', formula: null },
      { text: '2d6', formula: '2d6' },
    ]);
    expect(splitDiceSegments('table(xp)')).toEqual([{ text: 'table(xp)', dice: false }]);
  });

  it('is no bonus a player may roll', () => {
    expect(isRollFormula('table(p,15)+4')).toBe(false);
    expect(isRollFormula('table(p,15)+4', STATBLOCK_TEXT)).toBe(true);
  });
});
