/**
 * Rolls a formula with table calls (`tableCalls.ts`). Each call rolls the
 * template's dice and reads a cell for the total. A cell that starts with `=`
 * is a formula of its own and is rolled in turn: it may roll dice and call
 * tables, and `$roll` and `$natural` in it stand for the total that picked it
 * (the same here, since a table's dice carry no modifier). Any other cell adds
 * its number, or nothing where it is text. A cell can call its own table, so
 * rolling stops `TABLE_ROLL_LIMITS.depth` cells deep and after
 * `TABLE_ROLL_LIMITS.rolls` rolls on tables, and says so. A call with
 * `times=` is rolled that many times over, each one with its own crits, and a
 * call with `dice=` rolls those dice in place of the template's. Pure.
 */

import type { DiceRules } from '../../types/diceRulesTypes';
import type { RollingDice } from '../../types/diceSetTypes';
import type { TableRollStep, TableRollStop } from '../../types/tableRollTypes';
import { rollFormula, type DieLook, type RolledDie } from '../diceFormula';
import { FORMULA_LIMITS, parseFormula, type FormulaError, type ParsedFormula } from '../parseFormula';
import { asTerm, replaceCalls, tableCalls, type TableCall } from './tableCalls';

export const TABLE_ROLL_LIMITS = {
  /** Formula cells rolled one inside another. */
  depth: 20,
  /** Rolls on tables in one roll, crits and nested calls included. */
  rolls: 40,
} as const;

export interface TableRollContext {
  /** The text of the cell at `row` in lookup `table`, or undefined where there is none. */
  cell(table: string, row: string): string | undefined;
  /** The dice a table is rolled with: the template's set, as a formula. */
  dice: ParsedFormula;
  rules: Pick<DiceRules, 'defaultRoll' | 'explode'> | Pick<RollingDice, 'dice' | 'explode'>;
  /** Names and colours of the set's dice. */
  looks?: readonly (DieLook | undefined)[];
  random: () => number;
}

export interface TableRolled {
  /** Every die rolled, in order: the tables' and the formula's own. */
  rolls: RolledDie[];
  /** The dice of the first roll on a table, which decide a critical as a plain roll's would. */
  first: RolledDie[];
  total: number;
  steps: TableRollStep[];
  stopped?: TableRollStop;
}

interface RollState {
  readonly context: TableRollContext;
  readonly rolls: RolledDie[];
  first: RolledDie[] | null;
  readonly steps: TableRollStep[];
  count: number;
  stopped?: TableRollStop;
}

const PLAIN_NUMBER = /^[+-]?\d{1,9}$/;

/** `formula` worked out: its calls read off their tables, then the rest rolled as dice. */
function evaluate(formula: string, state: RollState, depth: number): number | FormulaError {
  const calls = tableCalls(formula);
  const values = calls.map((call) => rollCall(call, state, depth));
  const rest = replaceCalls(formula, calls, (_call, index) => asTerm(values[index]!));
  const parsed = parseFormula(rest, FORMULA_LIMITS.completed);
  if (!parsed.ok) return parsed;
  const rolled = rollFormula(parsed, state.context.random, state.context.rules);
  state.rolls.push(...rolled.rolls);
  return rolled.total;
}

/** What a cell adds, filling in its step: a formula cell rolled one deeper, a number, or nothing for text. */
function cellValue(cell: string, total: number, step: TableRollStep, state: RollState, depth: number): number {
  const written = cell.trim();
  if (PLAIN_NUMBER.test(written)) return Number(written);
  step.text = written;
  if (!written.startsWith('=')) return 0;
  const formula = written.slice(1).replace(/\$(?:roll|natural)\b/g, asTerm(total));
  const value = evaluate(formula, state, depth + 1);
  return typeof value === 'number' ? value : 0;
}

/** A formula of a call's option rolled, its dice kept with the roll's; null where it cannot be. */
function rollOption(formula: string, state: RollState): ReturnType<typeof rollFormula> | null {
  const parsed = parseFormula(formula, FORMULA_LIMITS.completed);
  if (!parsed.ok) return null;
  return rollFormula(parsed, state.context.random, state.context.rules);
}

/** The sum a call reads off its table: rolled `times=` times over (once where it names none). */
function rollCall(call: TableCall, state: RollState, depth: number): number {
  let times = 1;
  if (call.times !== undefined) {
    const rolled = rollOption(call.times, state);
    if (rolled === null) return 0;
    state.rolls.push(...rolled.rolls);
    times = Math.max(0, rolled.total);
  }
  let sum = 0;
  for (let time = 0; time < times && !state.stopped; time++) sum += rollOnce(call, state, depth);
  return sum;
}

/** The dice a call rolls its table with: its own `dice=`, else the template's. */
function callDice(call: TableCall, context: TableRollContext): ParsedFormula | null {
  if (call.dice === undefined) return context.dice;
  const parsed = parseFormula(call.dice, FORMULA_LIMITS.completed);
  return parsed.ok ? parsed : null;
}

/** One roll on a call's table, then one more each time the dice reach its crit. */
function rollOnce(call: TableCall, state: RollState, depth: number): number {
  const { context } = state;
  const diceFormula = callDice(call, context);
  if (diceFormula === null) return 0;
  let sum = 0;
  let crit = false;
  for (;;) {
    if (depth >= TABLE_ROLL_LIMITS.depth) state.stopped ??= 'depth';
    if (state.count >= TABLE_ROLL_LIMITS.rolls) state.stopped ??= 'rolls';
    if (state.stopped) return sum;
    state.count += 1;
    const dice = rollFormula(diceFormula, context.random, context.rules, call.dice === undefined ? context.looks : undefined);
    state.rolls.push(...dice.rolls);
    state.first ??= dice.rolls;
    const table = call.key === undefined ? call.name : `${call.name}${dice.total}`;
    const row = call.key ?? String(dice.total);
    const step: TableRollStep = { table, row, total: dice.total, value: 0, depth, ...(crit && { crit: true as const }) };
    state.steps.push(step);
    const cell = context.cell(table, row);
    if (cell === undefined) step.missing = true;
    else step.value = cellValue(cell, dice.total, step, state, depth);
    sum += step.value;
    if (call.crit === undefined || dice.total < call.crit) return sum;
    crit = true;
  }
}

/** Rolls `formula`, whose text around its table calls the dice parser must read (`tableFormulaProblem`). */
export function rollTableFormula(formula: string, context: TableRollContext): TableRolled | FormulaError {
  const state: RollState = { context, rolls: [], first: null, steps: [], count: 0 };
  const total = evaluate(formula, state, 0);
  if (typeof total !== 'number') return total;
  return {
    rolls: state.rolls,
    first: state.first ?? [],
    total,
    steps: state.steps,
    ...(state.stopped && { stopped: state.stopped }),
  };
}
