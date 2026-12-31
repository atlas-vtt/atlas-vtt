import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { rollPieces, writtenRoll } from '../../src/app/tools/textRolls';
import { DiceTool, type DiceRollInputs } from '../../src/app/tools/DiceTool';
import type { DiceRules } from '../../src/app/types/diceRulesTypes';

/** The rolls a text holds: what stands there, and the formula it throws. */
const rolls = (text: string): [string, string][] =>
  rollPieces(text).flatMap((piece) => (piece.formula === null ? [] : [[piece.text, piece.formula] as [string, string]]));

describe('a text written as one roll', () => {
  it.each([
    ['+2', '+2'],
    ['+4+1', '+4+1'],
    ['+4 + 1', '+4+1'],
    ['+4 + 1 - 2', '+4+1-2'],
    ['-1+2', '-1+2'],
    ['−1', '-1'],
    ['+2*3', '+2*3'],
    ['2d8+2', '2d8+2'],
    ['2d8 + 1', '2d8+1'],
    ['1d20+3', '1d20+3'],
    ['d20', 'd20'],
    ['D12', 'D12'],
    ['+2d6', '+2d6'],
    ['3d6kh2+1', '3d6kh2+1'],
    ['4d6r1kh3', '4d6r1kh3'],
    ['8d10x>=10cs>=8', '8d10x>=10cs>=8'],
    ['4dF+1', '4dF+1'],
    ['d%', 'd%'],
    ['2d6[fire damage] + 3', '2d6[fire damage]+3'],
    ['3d6 + -1', '3d6-1'],
    ['1d6 × 10', '1d6*10'],
    ['2 + 1d6', '2+1d6'],
    ['(1d8+2)*2', '(1d8+2)*2'],
    ['ATK: +4', '+4'],
  ])('rolls %s as %s', (text, formula) => {
    expect(rolls(text)).toEqual([[text, formula]]);
  });

  it.each(['3', '4+1', '2 + 3', 'x2', '5d', '1d0', '101d6', '1d20+10000', '+1.5', '*2', '1d6/0', ''])('rolls nothing for %j', (text) => {
    expect(rolls(text)).toEqual([]);
    expect(writtenRoll(text)).toBeNull();
  });

  it('keeps the spaces around a whole value as words', () => {
    expect(rollPieces(' 2 + 1d6 ')).toEqual([{ text: ' ', formula: null }, { text: '2 + 1d6', formula: '2+1d6' }, { text: ' ', formula: null }]);
  });
});

describe('the rolls of running text', () => {
  it('finds none in the numbers of sentences', () => {
    for (const text of [
      'Ten years ago 3 goblins took 2 horses.',
      'Recharge 5-6, levels 1–3, CR 1/4, 30 ft., 1 + 1, 2026-10-22',
      'It weighs +1.5 lb and has a +5ft reach; hd6 and x2d6 are no dice.',
      'Version 1.2d6 and 2d6.5 are numbers, not dice.',
      'Level 3 rogue, 2 attacks per turn',
    ]) expect(rolls(text), text).toEqual([]);
  });

  it('takes a sum of numbers after a sign as one bonus', () => {
    expect(rolls('Test Experience 3: +4+1, Never backs down +2')).toEqual([['+4+1', '+4+1'], ['+2', '+2']]);
    expect(rolls('Agility −1, Finesse +2')).toEqual([['−1', '-1'], ['+2', '+2']]);
  });

  it('takes a bonus and the dice after it as one roll, and a spaced dash as punctuation', () => {
    expect(rolls('Sneak +2 + 1d6 more')).toEqual([['+2 + 1d6', '+2+1d6']]);
    expect(rolls('Claws - Very Close - 1d12+2 phy')).toEqual([['1d12+2', '1d12+2']]);
    expect(rolls('Hit: 19 (2d10 + 8) slashing, then 1d4 * 10 gp')).toEqual([['2d10 + 8', '2d10+8'], ['1d4 * 10', '1d4*10']]);
  });

  it('takes dice on both sides of a slash as two rolls, the versatile weapon\'s grips, and a number after one as division', () => {
    expect(rolls('Versatile 1d8/1d10 slashing')).toEqual([['1d8', '1d8'], ['1d10', '1d10']]);
    expect(rolls('1d8 + 3 / 1D10 + 3')).toEqual([['1d8 + 3', '1d8+3'], ['1D10 + 3', '1D10+3']]);
    expect(rolls('half of 4d6/2 damage')).toEqual([['4d6/2', '4d6/2']]);
  });

  it('reads a value of one roll and other numbers term by term, not whole', () => {
    expect(rolls('1d6 2')).toEqual([['1d6', '1d6']]);
    expect(rolls('Hit: 7 (2d6) slashing')).toEqual([['2d6', '2d6']]);
  });

  it('keeps adv or dis after a roll with it, and only as a word of its own', () => {
    expect(rolls('Stealth +5 adv, Perception +3')).toEqual([['+5 adv', '+5 adv'], ['+3', '+3']]);
    expect(rolls('Bite: 1d20 + 4 dis')).toEqual([['1d20 + 4 dis', '1d20+4 dis']]);
    expect(rolls('ATK: +4 ADV')).toEqual([['ATK: +4 ADV', '+4 ADV']]);
    expect(rolls('+5 advantage on saves')).toEqual([['+5', '+5']]);
    expect(rolls('2 + 1d6 adv')).toEqual([['2 + 1d6 adv', '2+1d6 adv']]);
    expect(writtenRoll('1d20+5 adv')).toBe('1d20+5 adv');
    expect(writtenRoll('adv')).toBeNull();
  });

  it('rolls nothing past the limits a formula may have', () => {
    expect(rolls('Meteor 101d6, then 1d1001, then 1d6')).toEqual([['1d6', '1d6']]);
  });
});

describe('a bonus written as a sum, rolled by the dice tool', () => {
  const d20: DiceRules = { defaultRoll: '1d20', crit: 'natural' };
  const inputs = (face: number): DiceRollInputs => ({ random: () => (face - 0.5) / 20, rollId: () => 'roll', roller: () => 'GM', onFormulaError: vi.fn() });

  it('adds the whole sum to the set\'s dice, as it adds a single bonus', () => {
    const result = new DiceTool(new EventEmitter(), () => d20, inputs(7)).rollDice('+4+1')!;
    expect(result).toMatchObject({ formula: '1d20+4+1', modifiers: 5, total: 12 });
    expect(new DiceTool(new EventEmitter(), () => d20, inputs(7)).rollDice('+5')).toMatchObject({ formula: '1d20+5', modifiers: 5, total: 12 });
  });

  it('keeps the set\'s critical rule: only the d20 decides it', () => {
    expect(new DiceTool(new EventEmitter(), () => d20, inputs(20)).rollDice('+4+1')?.crit).toBe('high');
    expect(new DiceTool(new EventEmitter(), () => d20, inputs(1)).rollDice('-1+2')?.crit).toBe('low');
    expect(new DiceTool(new EventEmitter(), () => d20, inputs(10)).rollDice('+2*3')).toMatchObject({ formula: '1d20+2*3', total: 16 });
  });
});

describe('a formula with a reference still in it', () => {
  const rolled = (text: string): string[] => rollPieces(text).flatMap((piece) => (piece.formula === null ? [] : [piece.formula]));

  it.each([
    ['1d8 + (2 + 1d@luck)'], ['1d@luck!! + 1d8'], ['1d@half + (2 + 1d8)'], ['1d8 + 2 * 3 - @luck'], ['@luck + 2 + 1d8'], ['@luck[DEX] - 1d8'], ['@level d6 fire'], ['1d6 (@luck)'], ['d@luck + 1d8 + 3'], ['2d8@luck'], ['+4@luck'],
  ])('rolls no part of %s', (text) => {
    expect(rolled(text)).toEqual([]);
  });

  it.each([
    ['john-d@example.com - 1d12+2', ['1d12+2']], ['me@x.dev - 1d12+2', ['1d12+2']], ['Versatile 1d8/1d@luck slashing', ['1d8']], ['Versatile 1d@luck/1d8+2 slashing', ['1d8+2']],
    ['1d8 + @luck, then 2d6', ['2d6']], ['ask @DM for 1d6', ['1d6']], ['@mira 3 - 1d6', ['1d6']], ['- @mira 5\n- 1d6 damage', ['1d6']],
  ])('keeps what stands apart from it: %s', (text, kept) => {
    expect(rolled(text)).toEqual(kept);
  });

  it('reads a long line in one pass', () => {
    const rest = '1d6, '.repeat(30);
    const lines = [`@x${'-1'.repeat(4000)} then ${rest}`, `1d@x${' + 1'.repeat(4000)} then ${rest}`, `${'1'.repeat(8000)}d@x ${rest}`, `${'d@'.repeat(4000)} ${rest}`];
    const start = performance.now();
    for (const line of lines) expect(rolled(line).length).toBeGreaterThan(0);
    // A scan that goes back over the line for every roll took seconds here; one pass takes a few milliseconds.
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
