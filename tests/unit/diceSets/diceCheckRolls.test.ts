import { describe, expect, it, vi } from 'vitest';
import { rollDiceFormula, type DiceRollInputs } from '../../../src/app/tools/DiceTool';
import { checkFormula, repeatFormula } from '../../../src/app/tools/rollUnderCheck';
import type { DiceSet } from '../../../src/app/types/diceSetTypes';

const WFRP: DiceSet = {
  id: 'wfrp', name: 'WFRP', builtIn: false, dice: [{ count: 1, sides: 100 }], crit: 'none',
  advantage: { kind: 'keep' }, disadvantage: { kind: 'keep' },
  check: { kind: 'roll-under', degree: { kind: 'tens-difference' } },
};
const { check: _, ...PLAIN } = WFRP;

/** Inputs whose d100 shows `faces` in turn. */
function inputs(...faces: number[]): DiceRollInputs {
  const queue = [...faces];
  return {
    random: () => ((queue.shift() ?? 1) - 0.5) / 100,
    rollId: () => 'roll',
    roller: () => 'GM',
    onFormulaError: vi.fn(),
  };
}

describe('rolling a bare bonus with a set that checks', () => {
  it('makes every constant the target and keeps the dice alone as the total', () => {
    const result = rollDiceFormula('+30[Melee]+40[Easy]', WFRP, inputs(70))!;
    expect(result.total).toBe(70);
    expect(result.modifiers).toBe(0);
    expect(result.formula).toBe('1d100');
    expect(result.namedModifiers).toBeUndefined();
    expect(result.check).toEqual({ target: 70, terms: [{ label: 'Melee', value: 30 }, { label: 'Easy', value: 40 }], passed: true, levels: 0 });
    expect(result.crit).toBeNull();
  });

  it('a plain target has no terms, and a typed minus lowers it', () => {
    expect(rollDiceFormula('+65', WFRP, inputs(70))!.check).toEqual({ target: 65, passed: false, levels: -1 });
    expect(rollDiceFormula('+65-20[Hard]', WFRP, inputs(40))!.check).toEqual({ target: 45, terms: [{ label: 'Hard', value: -20 }], passed: true, levels: 0 });
  });

  it('keeps the lower die with advantage and the higher with disadvantage', () => {
    const up = rollDiceFormula('+65', WFRP, inputs(20, 80), undefined, 'advantage')!;
    expect(up.total).toBe(20);
    expect(up.check?.passed).toBe(true);
    expect(up.advantage).toBe('advantage');
    const down = rollDiceFormula('+65', WFRP, inputs(20, 80), undefined, 'disadvantage')!;
    expect(down.total).toBe(80);
    expect(down.check?.passed).toBe(false);
  });

  it('is no check without a bonus, with dice written out or when the bonus is no plain sum', () => {
    expect(rollDiceFormula('', WFRP, inputs(42))!.check).toBeUndefined();
    const written = rollDiceFormula('1d100+5', WFRP, inputs(42))!;
    expect(written.check).toBeUndefined();
    expect(written.total).toBe(47);
    expect(rollDiceFormula('+1d6', WFRP, inputs(42, 3))!.check).toBeUndefined();
    const doubled = rollDiceFormula('+65*2', WFRP, inputs(42))!;
    expect(doubled.check).toBeUndefined();
    expect(doubled.total).toBe(172);
  });

  it('a set without a check rolls the bonus as today', () => {
    const result = rollDiceFormula('+65', PLAIN, inputs(20))!;
    expect(result.total).toBe(85);
    expect(result.modifiers).toBe(65);
    expect(result.check).toBeUndefined();
  });

  it('falls back to the set rule for a critical the check does not name', () => {
    const coc: DiceSet = { ...WFRP, crit: 'roll-under', check: { kind: 'roll-under' } };
    expect(rollDiceFormula('+65', coc, inputs(1))!.crit).toBe('high');
    expect(rollDiceFormula('+65', coc, inputs(100))!.crit).toBe('low');
    expect(rollDiceFormula('+65', coc, inputs(50))!.crit).toBeNull();
    const passed = rollDiceFormula('+100', coc, inputs(100))!;
    expect(passed.check).toEqual({ target: 100, passed: true });
    expect(passed.crit).toBeNull();
    const failed = rollDiceFormula('+0', coc, inputs(1))!;
    expect(failed.check).toEqual({ target: 0, passed: false });
    expect(failed.crit).toBeNull();
  });
});

describe('tray check formulas', () => {
  it.each([
    ['1d100 + 65', '+65'],
    ['1d100 - 10', '-10'],
    ['1d100+60+5', '+65'],
    ['1d100+30[Melee]+40[Easy]', '+30[Melee]+40[Easy]'],
    ['1d100+65-20[Hard]', '+65-20[Hard]'],
    ['1d100+5-5', '+0'],
    ['1d100 + 50 adv', '+50 adv'],
    ['1d100 + 50 Dis', '+50 Dis'],
  ])('uses the constants of %s as the target %s', (formula, expected) => {
    expect(checkFormula(formula, WFRP)).toBe(expected);
  });

  it.each([
    '1d100', '+65', '1d20 + 5', '2d100 + 5', '1d100 + 1d6 + 5', '-1d100 + 5',
    '1d100r1 + 5', '1d100kh1 + 5', '1d100! + 5', '1d100cs>50 + 5',
    '1d100*2 + 5', '1d100/2 + 5', '1d100 + banana',
  ])('leaves %s as written', (formula) => {
    expect(checkFormula(formula, WFRP)).toBe(formula);
  });

  it('only converts the exact single group of a set that checks', () => {
    expect(checkFormula('1d100 + 65', PLAIN)).toBe('1d100 + 65');
    expect(checkFormula('1d100 + 65', { ...WFRP, dice: [{ count: 1, sides: 100 }, { count: 1, sides: 6 }] })).toBe('1d100 + 65');
    expect(checkFormula('2d100 + 65', { ...WFRP, dice: [{ count: 2, sides: 100 }] })).toBe('+65');
  });

  it('rolls written labeled targets with their named terms', () => {
    const result = rollDiceFormula(checkFormula('1d100+30[Melee]+40[Easy]', WFRP), WFRP, inputs(42))!;
    expect(result.check).toEqual({ target: 70, terms: [{ label: 'Melee', value: 30 }, { label: 'Easy', value: 40 }], passed: true, levels: 3 });
    expect(repeatFormula(result)).toBe('+30[Melee]+40[Easy]');
    expect(repeatFormula(rollDiceFormula('+65-20[Hard]', WFRP, inputs(42))!)).toBe('+65-20[Hard]');
  });

  it('repeats a check against its signed target and other rolls as written', () => {
    const positive = rollDiceFormula('+65', WFRP, inputs(42))!;
    const negative = rollDiceFormula('-5', WFRP, inputs(42))!;
    const sum = rollDiceFormula('1d100+65', PLAIN, inputs(42))!;
    expect(repeatFormula(positive)).toBe('+65');
    expect(repeatFormula(negative)).toBe('-5');
    expect(repeatFormula(sum)).toBe('1d100+65');
    expect(rollDiceFormula(repeatFormula(positive), WFRP, inputs(42))!.check).toEqual({ target: 65, passed: true, levels: 2 });
  });
});
