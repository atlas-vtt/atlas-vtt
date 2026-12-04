/**
 * Roll-under checks: a set with a `check` rolls a bare bonus as the target its
 * dice must roll at or under, and says how well the roll went.
 */

import { setRoll } from '../gameSystems/diceSets';
import type { CheckBand, CheckDegree, RollingDice, RollUnderCheck } from '../types/diceSetTypes';
import type { DiceRollResult, RollCheck } from '../types/diceTypes';
import type { CompleteFormula } from './completeFormula';
import { defaultDiceOf, type DiceCrit } from './diceCrit';
import { parseFormula } from './parseFormula';
import { writtenSide } from './writtenAdvantage';

/** How a check went; `crit` null where the check itself names no critical and the set's own rule decides. */
export type CheckJudgement = Omit<RollCheck, 'target' | 'terms'> & { crit: DiceCrit };

const tens = (value: number): number => Math.floor(value / 10);
const signed = (value: number): string => `${value < 0 ? '' : '+'}${value}`;

/**
 * What the dice tray rolls for `formula` with a set that checks: the set's own dice with a modifier
 * (`1d100 + 65`) as the bare target (`+65`), as a statblock sends it; any other formula as it is.
 */
export function checkFormula(formula: string, rolling: RollingDice): string {
  const [group, ...more] = rolling.dice;
  if (rolling.check?.kind !== 'roll-under' || !group || more.length > 0) return formula;
  const written = writtenSide(formula);
  const parsed = parseFormula(written.formula);
  if (!parsed.ok || !parsed.linear) return formula;
  const dice = parsed.terms.filter((term) => term.kind === 'dice');
  const constants = parsed.terms.filter((term) => term.kind === 'constant');
  const [die] = dice;
  if (dice.length !== 1 || !die || constants.length === 0 || die.negative || die.count !== group.count || die.faces !== group.sides
    || die.fate || die.reroll || die.keep || die.explode || die.tally || die.advantage || die.sharedUnits) return formula;
  const target = constants.some((term) => term.label)
    ? constants.map((term) => `${signed(term.negative ? -term.value : term.value)}${term.label ? `[${term.label}]` : ''}`).join('')
    : signed(constants.reduce((sum, term) => sum + (term.negative ? -term.value : term.value), 0));
  return `${target}${written.word ? ` ${written.word}` : ''}`;
}

/** What rolls a logged roll again: a check's target as a bare bonus, since its `formula` names the dice alone. */
export function repeatFormula(entry: DiceRollResult): string {
  const check = entry.check;
  if (!check) return entry.formula;
  if (!check.terms?.length) return signed(check.target);
  const plain = check.target - check.terms.reduce((sum, term) => sum + term.value, 0);
  return `${plain ? signed(plain) : ''}${check.terms.map((term) => `${signed(term.value)}[${term.label}]`).join('')}`;
}

/**
 * `result` as a check where `rolling` checks and the formula was a bare bonus
 * that is a plain sum: its constants are the target, and the result reads as a
 * roll of the dice alone, so a reader that knows no checks shows `1d100 = 34`.
 * An empty formula has no target and rolls as it is.
 */
export function asCheck(result: DiceRollResult, rolling: RollingDice, complete: CompleteFormula): DiceRollResult {
  const check = rolling.check;
  const bonus = complete.parsed.terms.some((term) => term.kind === 'constant');
  if (check?.kind !== 'roll-under' || complete.written || result.linear === false || !bonus) return result;
  const roll = result.total - result.modifiers;
  const { crit, ...judged } = judgeCheck(roll, result.modifiers, check, oneD100Face(result, rolling));
  const { namedModifiers, ...rest } = result;
  return {
    ...rest,
    formula: setRoll(rolling.dice),
    modifiers: 0,
    total: roll,
    check: { target: result.modifiers, ...(namedModifiers && { terms: namedModifiers }), ...judged },
    crit: crit ?? (result.crit === (judged.passed ? 'high' : 'low') ? result.crit : null),
  };
}

function oneD100Face(result: DiceRollResult, rolling: RollingDice): number | null {
  const [only, ...more] = rolling.dice;
  if (!only || more.length > 0 || only.count !== 1 || only.sides !== 100) return null;
  return defaultDiceOf(result.rolls, rolling)?.[0]?.value ?? null;
}

/**
 * Judges `roll`, the dice total, against `target`. `die` is the face of the
 * set's one d100, or null where its dice are anything else: doubles and the
 * tens-based degrees need it.
 */
export function judgeCheck(roll: number, target: number, check: RollUnderCheck, die: number | null): CheckJudgement {
  const autoPass = check.autoPass !== undefined && roll <= check.autoPass;
  const autoFail = check.autoFail !== undefined && roll >= check.autoFail;
  const passed = autoFail ? false : autoPass || roll <= target;
  const automatic = autoPass || autoFail;
  const crit = checkCrit(roll, target, check, die, passed);
  const band = passed && check.degree?.kind === 'bands' ? bandMet(roll, target, check.degree.bands) : undefined;
  const levels = check.degree ? levelsOf(check.degree, roll, target, die, passed, automatic, crit === 'high') : undefined;
  return {
    passed,
    ...(automatic && { automatic: true as const }),
    ...(band !== undefined && { band }),
    ...(levels !== undefined && { levels }),
    crit,
  };
}

function checkCrit(roll: number, target: number, check: RollUnderCheck, die: number | null, passed: boolean): DiceCrit {
  const double = check.doubles === true && die !== null && isDouble(die, check.doubleZero === true);
  if (passed) {
    const exact = check.exact === true && roll === target;
    const lowTarget = check.lowTargetCrit === true && target <= 0 && roll === check.autoPass;
    return double || exact || lowTarget ? 'high' : null;
  }
  if (double && (check.fumbleOnlyOver !== true || roll > target)) return 'low';
  const fumble = check.fumble;
  return fumble && target < fumble.below && roll >= fumble.from ? 'low' : null;
}

/** 11, 22 … 99 on a d100; 100, read as 00, where `zero` says so. */
function isDouble(die: number, zero: boolean): boolean {
  if (die === 100) return zero;
  return die >= 11 && die <= 99 && die % 11 === 0;
}

/** The band with the highest divisor met: the roll is at or under ⌊target ÷ divisor⌋. */
function bandMet(roll: number, target: number, bands: readonly CheckBand[]): string | undefined {
  let best: CheckBand | undefined;
  for (const band of bands) {
    if (roll <= Math.floor(target / band.divisor) && (!best || band.divisor > best.divisor)) best = band;
  }
  return best?.name;
}

function levelsOf(
  degree: CheckDegree, roll: number, target: number, die: number | null, passed: boolean, automatic: boolean, critical: boolean,
): number | undefined {
  if (degree.kind === 'bands' || die === null) return undefined;
  if (degree.kind === 'tens-difference') {
    const difference = tens(target) - tens(roll);
    if (!automatic || degree.autoLevels !== true) return difference;
    return passed ? Math.max(difference, 1) : Math.min(difference, -1);
  }
  if (!passed) return undefined;
  const overflow = degree.overflow === true && target > 100 ? Math.max(tens(target - 100), 1) : 0;
  return Math.max(tens(roll), degree.least ?? 0) + (critical ? degree.critLevels ?? 0 : 0) + overflow;
}
