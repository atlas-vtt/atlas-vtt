import { describe, expect, it } from 'vitest';
import { judgeCheck } from '../rollUnderCheck';
import type { RollUnderCheck } from '../../types/diceSetTypes';

type Row = [roll: number, target: number, expected: ReturnType<typeof judgeCheck>];

/** Judges each row as a roll of one d100, whose face is the roll. */
function judgesAll(check: RollUnderCheck, rows: Row[]): void {
  for (const [roll, target, expected] of rows) {
    expect(judgeCheck(roll, target, check, roll), `${roll} vs ${target}`).toEqual(expected);
  }
}

const WFRP_COMBAT: RollUnderCheck = { kind: 'roll-under', degree: { kind: 'tens-difference' }, doubles: true };
const WFRP: RollUnderCheck = { kind: 'roll-under', degree: { kind: 'tens-difference', autoLevels: true }, autoPass: 5, autoFail: 96, doubles: true };
const BROKEN_EMPIRES: RollUnderCheck = {
  kind: 'roll-under', degree: { kind: 'roll-tens', least: 1, critLevels: 3 }, autoPass: 5, autoFail: 99,
  doubles: true, fumbleOnlyOver: true, doubleZero: true, exact: true,
};
const BROKEN_EMPIRES_FULL: RollUnderCheck = {
  ...BROKEN_EMPIRES, degree: { kind: 'roll-tens', least: 1, critLevels: 3, overflow: true }, lowTargetCrit: true,
};
const CALL_OF_CTHULHU: RollUnderCheck = {
  kind: 'roll-under', degree: { kind: 'bands', bands: [{ name: 'Hard', divisor: 2 }, { name: 'Extreme', divisor: 5 }] }, fumble: { below: 50, from: 96 },
};

describe('judgeCheck', () => {
  it('WFRP doubles: levels are the target tens less the roll tens, a double crits on a pass and fumbles on a fail', () => {
    judgesAll(WFRP_COMBAT, [
      [14, 49, { passed: true, levels: 3, crit: null }],
      [91, 28, { passed: false, levels: -7, crit: null }],
      [33, 49, { passed: true, levels: 1, crit: 'high' }],
      [66, 49, { passed: false, levels: -2, crit: 'low' }],
    ]);
  });

  it('WFRP: 01–05 always pass and 96–00 always fail, at least one level either way', () => {
    judgesAll(WFRP, [
      [3, 20, { passed: true, automatic: true, levels: 2, crit: null }],
      [4, 2, { passed: true, automatic: true, levels: 1, crit: null }],
      [97, 120, { passed: false, automatic: true, levels: -1, crit: null }],
      [99, 120, { passed: false, automatic: true, levels: -1, crit: 'low' }],
      [100, 49, { passed: false, automatic: true, levels: -6, crit: null }],
      [58, 52, { passed: false, levels: 0, crit: null }],
    ]);
  });

  it('WFRP without automatic levels keeps the tens difference on an automatic result', () => {
    const plain: RollUnderCheck = { ...WFRP, degree: { kind: 'tens-difference' } };
    judgesAll(plain, [
      [97, 120, { passed: false, automatic: true, levels: 3, crit: null }],
      [4, 2, { passed: true, automatic: true, levels: 0, crit: null }],
    ]);
  });

  it('The Broken Empires: the roll tens are the levels, doubles and the exact target crit, 00 is a double', () => {
    judgesAll(BROKEN_EMPIRES, [
      [47, 65, { passed: true, levels: 4, crit: null }],
      [6, 65, { passed: true, levels: 1, crit: null }],
      [70, 65, { passed: false, crit: null }],
      [44, 65, { passed: true, levels: 7, crit: 'high' }],
      [65, 65, { passed: true, levels: 9, crit: 'high' }],
      [77, 65, { passed: false, crit: 'low' }],
      [3, 1, { passed: true, automatic: true, levels: 1, crit: null }],
      [4, 0, { passed: true, automatic: true, levels: 1, crit: null }],
      [4, -10, { passed: true, automatic: true, levels: 1, crit: null }],
      [99, 99, { passed: false, automatic: true, crit: null }],
      [99, 98, { passed: false, automatic: true, crit: 'low' }],
      [100, 65, { passed: false, automatic: true, crit: 'low' }],
      [100, 100, { passed: false, automatic: true, crit: null }],
      [99, 120, { passed: false, automatic: true, crit: null }],
      [87, 120, { passed: true, levels: 8, crit: null }],
      [88, 120, { passed: true, levels: 11, crit: 'high' }],
      [5, 0, { passed: true, automatic: true, levels: 1, crit: null }],
      [83, 105, { passed: true, levels: 8, crit: null }],
    ]);
  });

  it('The Broken Empires with its two options: the auto-pass face crits at a target of 0 or less, and targets over 100 add levels', () => {
    judgesAll(BROKEN_EMPIRES_FULL, [
      [5, 0, { passed: true, automatic: true, levels: 4, crit: 'high' }],
      [3, 0, { passed: true, automatic: true, levels: 1, crit: null }],
      [5, 3, { passed: true, automatic: true, levels: 1, crit: null }],
      [83, 105, { passed: true, levels: 9, crit: null }],
      [83, 120, { passed: true, levels: 10, crit: null }],
      [83, 100, { passed: true, levels: 8, crit: null }],
      [44, 120, { passed: true, levels: 9, crit: 'high' }],
    ]);
  });

  it('a face of 100 is no double without doubleZero', () => {
    const { doubleZero: _, ...withoutZero } = BROKEN_EMPIRES;
    judgesAll(withoutZero, [[100, 65, { passed: false, automatic: true, crit: null }]]);
  });

  it('Call of Cthulhu: the highest band met names the pass, and 96+ fumbles under a target of 50', () => {
    judgesAll(CALL_OF_CTHULHU, [
      [30, 65, { passed: true, band: 'Hard', crit: null }],
      [13, 65, { passed: true, band: 'Extreme', crit: null }],
      [33, 65, { passed: true, crit: null }],
      [66, 65, { passed: false, crit: null }],
      [97, 40, { passed: false, crit: 'low' }],
      [96, 49, { passed: false, crit: 'low' }],
      [95, 40, { passed: false, crit: null }],
      [97, 60, { passed: false, crit: null }],
      [100, 60, { passed: false, crit: null }],
    ]);
  });

  it('on dice other than one d100, doubles and the tens degrees judge nothing', () => {
    expect(judgeCheck(11, 49, WFRP_COMBAT, null)).toEqual({ passed: true, crit: null });
    expect(judgeCheck(11, 49, BROKEN_EMPIRES, null)).toEqual({ passed: true, crit: null });
    expect(judgeCheck(10, 30, CALL_OF_CTHULHU, null)).toEqual({ passed: true, band: 'Hard', crit: null });
  });
});
