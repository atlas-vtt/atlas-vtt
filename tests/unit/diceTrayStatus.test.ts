import { describe, expect, it } from 'vitest';
import { BUILT_IN_DICE_SETS } from '../../src/app/gameSystems/builtInDiceSets';
import { advantageSidesFor, ruledSides } from '../../src/app/tools/diceAdvantage';
import { rollingWith } from '../../src/app/tools/DiceTool';
import { DiceTool } from '../../src/app/tools/DiceTool';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import {
  advantageMoot, statusMessage, trayStatus, type TrayAdvantage,
} from '../../src/app/react/components/dice/diceTrayStatus';

const d20 = BUILT_IN_DICE_SETS.find((set) => set.id === 'builtin:d20')!;
const advantage: TrayAdvantage = { sides: ruledSides(d20), applies: (formula) => advantageSidesFor(formula, d20).length > 0, dice: 'd20' };
const tool = new DiceTool(new EventEmitter(), () => rollingWith(d20, undefined).rules, {
  random: () => 0.5, rollId: () => 'id', roller: () => 'GM', onFormulaError: () => undefined,
});
const check = (formula: string, side: 'advantage' | 'disadvantage' | null): ReturnType<DiceTool['checkRoll']> =>
  tool.checkRoll(formula, side ? { advantage: side } : undefined);

const percentile = BUILT_IN_DICE_SETS.find((set) => set.id === 'builtin:percentile-check')!;
const checkTool = new DiceTool(new EventEmitter(), () => percentile, {
  random: () => 0.5, rollId: () => 'check', roller: () => 'GM', onFormulaError: () => undefined,
});
const rolling = checkTool.rollingDice();
const checkAdvantage: TrayAdvantage = {
  sides: ruledSides(rolling), applies: (formula) => advantageSidesFor(formula, rolling).length > 0, dice: 'd100',
};
const checkRoll = (formula: string, side: 'advantage' | 'disadvantage' | null): ReturnType<DiceTool['checkRoll']> =>
  checkTool.checkRoll(formula, side ? { advantage: side } : undefined);

describe('dice tray status', () => {
  it('says what to do with an empty tray and with a modifier alone', () => {
    expect(trayStatus('', 'normal', advantage, check)).toEqual({ kind: 'empty' });
    const modifierOnly = trayStatus('+4', 'normal', advantage, check);
    expect(modifierOnly).toEqual({ kind: 'no-dice', modifier: 4 });
    expect(statusMessage(modifierOnly)).toBe('');
  });

  it('rolls a typed formula the parser takes, with the side where advantage changes it', () => {
    expect(trayStatus('4d6kh3', 'advantage', advantage, check)).toEqual({ kind: 'ready', formula: '4d6kh3', advantage: null });
    expect(trayStatus('1d20 − 2', 'advantage', advantage, check)).toEqual({ kind: 'ready', formula: '1d20 - 2', advantage: 'advantage' });
  });

  it('rolls a modifier alone or the check set\'s dice and modifier against the target', () => {
    expect(trayStatus('+65', 'normal', checkAdvantage, checkRoll, rolling)).toEqual({ kind: 'ready', formula: '+65', advantage: null });
    expect(trayStatus('1d100 + 65', 'normal', checkAdvantage, checkRoll, rolling)).toEqual({ kind: 'ready', formula: '+65', advantage: null });
    expect(trayStatus('1d100 − 10', 'normal', checkAdvantage, checkRoll, rolling)).toEqual({ kind: 'ready', formula: '-10', advantage: null });
    expect(trayStatus('1d100 + 60 + 5', 'normal', checkAdvantage, checkRoll, rolling)).toEqual({ kind: 'ready', formula: '+65', advantage: null });
    expect(trayStatus('', 'normal', checkAdvantage, checkRoll, rolling)).toEqual({ kind: 'empty' });
  });

  it('applies the check set\'s tens-die advantage to the target formula', () => {
    expect(trayStatus('+50', 'advantage', checkAdvantage, checkRoll, rolling)).toEqual({ kind: 'ready', formula: '+50', advantage: 'advantage' });
    expect(trayStatus('1d100 + 50', 'advantage', checkAdvantage, checkRoll, rolling)).toEqual({ kind: 'ready', formula: '+50', advantage: 'advantage' });
    expect(trayStatus('1d100 + 50 dis', 'normal', checkAdvantage, checkRoll, rolling)).toEqual({ kind: 'ready', formula: '+50 dis', advantage: null });
  });

  it('keeps other explicit dice and formulas without a check as written', () => {
    expect(trayStatus('1d100 + 1d6 + 5', 'normal', checkAdvantage, checkRoll, rolling)).toEqual({ kind: 'ready', formula: '1d100 + 1d6 + 5', advantage: null });
    expect(trayStatus('1d100', 'normal', checkAdvantage, checkRoll, rolling)).toEqual({ kind: 'ready', formula: '1d100', advantage: null });
    expect(trayStatus('+4', 'normal', advantage, check, d20)).toEqual({ kind: 'no-dice', modifier: 4 });
    expect(trayStatus('1d100 + 65', 'normal', advantage, check, d20)).toEqual({ kind: 'ready', formula: '1d100 + 65', advantage: null });
    expect(trayStatus('1d100 + 65', 'normal', advantage, check)).toEqual({ kind: 'ready', formula: '1d100 + 65', advantage: null });
  });

  it('refuses invalid targets and invalid dice before rolling a check', () => {
    expect(trayStatus('+65 +', 'normal', checkAdvantage, checkRoll, rolling)).toEqual({ kind: 'invalid', formula: '+65 +', code: 'syntax', byAdvantage: false });
    expect(trayStatus('1d100kh2 + 65', 'normal', checkAdvantage, checkRoll, rolling)).toEqual({ kind: 'invalid', formula: '1d100kh2 + 65', code: 'modifier', byAdvantage: false });
  });

  it('says why a formula cannot be rolled, before anything rolls', () => {
    const status = trayStatus('2d+banana', 'normal', advantage, check);
    expect(status).toEqual({ kind: 'invalid', formula: '2d+banana', code: 'syntax', byAdvantage: false });
    expect(statusMessage(status)).toBe('“2d” is not a die or a number');
    expect(statusMessage(trayStatus('2d1', 'normal', advantage, check))).toBe('“2d1”: dice have 2 to 1,000 faces');
    expect(statusMessage(trayStatus('4d6kh5', 'normal', advantage, check))).toBe('“4d6kh5” does not fit its dice');
    expect(trayStatus('101d6', 'normal', advantage, check)).toMatchObject({ kind: 'invalid', code: 'dice' });
  });

  it('counts the die advantage adds toward the limit', () => {
    const status = trayStatus('99d6 + 1d20', 'advantage', advantage, check);
    expect(status).toEqual({ kind: 'invalid', formula: '99d6 + 1d20', code: 'dice', byAdvantage: true });
    expect(statusMessage(status)).toBe('Advantage adds a die: take one away or roll Normal');
    expect(trayStatus('99d6 + 1d20', 'normal', advantage, check).kind).toBe('ready');
  });

  it('holds advantage moot only where dice stand that it does not change', () => {
    expect(advantageMoot('', advantage)).toBe(false);
    expect(advantageMoot('2d6', advantage)).toBe(true);
    expect(advantageMoot('1d20 + 2d6', advantage)).toBe(false);
    expect(advantageMoot('2d6', undefined)).toBe(false);
  });
});
