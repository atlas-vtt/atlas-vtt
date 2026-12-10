import { describe, expect, it, vi } from 'vitest';
import { PERCENTILE_CHECK_DICE_SET_ID } from '../../../src/app/gameSystems/builtInDiceSets';
import { findDiceSet } from '../../../src/app/gameSystems/diceSetResolution';
import { CALL_OF_CTHULHU } from '../../../src/app/gameSystems/presets/callOfCthulhu';
import { PERCENTILE_CREATURE } from '../../../src/app/statblocks/presets/percentileCreature';
import { rollDiceFormula, type DiceRollInputs } from '../../../src/app/tools/DiceTool';
import type { DiceSet } from '../../../src/app/types/diceSetTypes';

/** Inputs whose dice show `faces` in turn: each value is the face a d`sides` shows. */
function inputs(...faces: Array<[number, number]>): DiceRollInputs {
  const queue = [...faces];
  return {
    random: () => {
      const [face, sides] = queue.shift() ?? [1, 2];
      return (face - 0.5) / sides;
    },
    rollId: () => 'roll',
    roller: () => 'GM',
    onFormulaError: vi.fn(),
  };
}

const percentileCheck = findDiceSet([], PERCENTILE_CHECK_DICE_SET_ID)!;
const oldPercentile = findDiceSet([], 'builtin:d100-roll-under')!;

describe('the percentile check set', () => {
  it('is what Call of Cthulhu rolls: Hard and Extreme bands, a fumble from 96 under 50, bonus and penalty tens dice', () => {
    expect(findDiceSet([], CALL_OF_CTHULHU.rules.diceSetId)).toEqual<DiceSet>({
      id: 'builtin:percentile-check', name: 'Percentile check', builtIn: true,
      dice: [{ count: 1, sides: 100 }], crit: 'roll-under',
      advantage: { kind: 'keep', tensOnly: true }, disadvantage: { kind: 'keep', tensOnly: true },
      check: { kind: 'roll-under', autoPass: 1, autoFail: 100, degree: { kind: 'bands', bands: [{ name: 'Hard', divisor: 2 }, { name: 'Extreme', divisor: 5 }] }, fumble: { below: 50, from: 96 } },
    });
  });

  it('leaves the d100 roll-under set as it was', () => {
    expect(oldPercentile).toEqual<DiceSet>({
      id: 'builtin:d100-roll-under', name: 'd100 roll-under', builtIn: true,
      dice: [{ count: 1, sides: 100 }], crit: 'roll-under', advantage: { kind: 'keep' }, disadvantage: { kind: 'keep' },
    });
  });

  it('rolls a bonus die as a second tens die that shares the units, keeping the lower tens', () => {
    const result = rollDiceFormula('', percentileCheck, inputs([47, 100], [3, 10]), undefined, 'advantage')!;
    expect(result.total).toBe(27);
  });

  it('judges a skill against its bands, and the set rule crits 01 and fumbles 100', () => {
    expect(rollDiceFormula('+65', percentileCheck, inputs([30, 100]))?.check).toEqual({ target: 65, passed: true, band: 'Hard' });
    const critical = rollDiceFormula('+65', percentileCheck, inputs([1, 100]))!;
    expect(critical.check).toEqual({ target: 65, passed: true, automatic: true, band: 'Extreme' });
    expect(critical.crit).toBe('high');
    const fumble = rollDiceFormula('+60', percentileCheck, inputs([100, 100]))!;
    expect(fumble.check).toEqual({ target: 60, passed: false, automatic: true });
    expect(fumble.crit).toBe('low');
    expect(rollDiceFormula('+40', percentileCheck, inputs([97, 100]))?.crit).toBe('low');
  });

  it('always passes 01 and fails 100 even across the target', () => {
    const passed = rollDiceFormula('+0', percentileCheck, inputs([1, 100]))!;
    expect(passed.check).toEqual({ target: 0, passed: true, automatic: true });
    expect(passed.crit).toBe('high');
    const failed = rollDiceFormula('+100', percentileCheck, inputs([100, 100]))!;
    expect(failed.check).toEqual({ target: 100, passed: false, automatic: true });
    expect(failed.crit).toBe('low');
    expect(rollDiceFormula('+50', percentileCheck, inputs([20, 100]))?.check).toEqual({ target: 50, passed: true, band: 'Hard' });
    expect(rollDiceFormula('+65', percentileCheck, inputs([81, 100]))?.crit).toBeNull();
  });

  it('the old set still adds the bonus', () => {
    const result = rollDiceFormula('+65', oldPercentile, inputs([30, 100]))!;
    expect(result.total).toBe(95);
    expect(result.check).toBeUndefined();
  });
});

describe('the Percentile creature', () => {
  it('rolls its characteristics and skills as checks', () => {
    const blocks = PERCENTILE_CREATURE.template.layout.blocks;
    expect(blocks.find((block) => block.id === 'pcstats0')).toMatchObject({ rollable: true });
    expect(blocks.find((block) => block.id === 'pcskill0')).toMatchObject({ rollable: true });
    expect(PERCENTILE_CREATURE.template.diceSetId).toBe('builtin:percentile-check');
    expect(PERCENTILE_CREATURE.revision).toBe(7);
  });
});
