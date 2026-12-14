/**
 * Table calls in a roll formula: `table(p, 15, crit=10) + 4` reads its result
 * off one of a statblock template's lookup tables instead of adding up dice.
 *
 * - `table(name)` rolls the template's dice and reads lookup `name` at the total.
 * - `table(name, key)` reads the lookup for that total, `name` followed by the
 *   total (`p10` for a 10), at `key`: one lookup per total, each keyed by
 *   something else, such as a weapon's power.
 * - `crit=N` rolls the same table again while the dice alone come to N or more,
 *   and adds each result.
 *
 * Everything else in the formula is dice and numbers as the dice parser reads
 * them. Pure.
 */

import { FORMULA_LIMITS, parseFormula, type FormulaError } from '../parseFormula';

export interface TableCall {
  /** The lookup's name, or the start of the names of its per-total lookups. */
  readonly name: string;
  /** The row read in the lookup for the total; absent where the total is the row. */
  readonly key?: string;
  /** The dice alone at or above this roll the table again. */
  readonly crit?: number;
  /** Where the call starts and ends in the formula. */
  readonly at: number;
  readonly end: number;
}

const NAME = String.raw`[\p{L}_][\p{L}\p{N}_-]{0,63}`;
const KEY = String.raw`[\p{L}\p{N}_.-]{1,32}`;
const CALL = new RegExp(
  String.raw`(?<![\p{L}\p{N}_])table\(\s*(${NAME})\s*(?:,\s*(?!crit\s*=)(${KEY})\s*)?(?:,\s*crit\s*=\s*(\d{1,4})\s*)?\)`,
  'giu',
);

/** The table calls of `formula`, in order. */
export function tableCalls(formula: string): TableCall[] {
  return [...formula.matchAll(CALL)].map((match) => ({
    name: match[1]!,
    ...(match[2] !== undefined && { key: match[2] }),
    ...(match[3] !== undefined && { crit: Number(match[3]) }),
    at: match.index,
    end: match.index + match[0].length,
  }));
}

/** Whether `formula` holds a table call. */
export function hasTableCall(formula: string): boolean {
  return tableCalls(formula).length > 0;
}

/** `formula` with each table call replaced by what `value` gives for it. */
export function replaceCalls(formula: string, calls: readonly TableCall[], value: (call: TableCall, index: number) => string): string {
  let text = '';
  let last = 0;
  calls.forEach((call, index) => {
    text += formula.slice(last, call.at) + value(call, index);
    last = call.end;
  });
  return text + formula.slice(last);
}

/** A table result as the dice parser reads it in place of its call: a negative one in brackets. */
export function asTerm(value: number): string {
  return value < 0 ? `(${value})` : String(value);
}

/**
 * Whether the formula around its table calls is one the dice parser reads, checked before anything
 * is rolled: each call stands in as a number. Null where it is, else the parser's reason.
 */
export function tableFormulaProblem(formula: string): FormulaError | null {
  const calls = tableCalls(formula);
  if (calls.length === 0) return { ok: false, code: 'syntax' };
  const rest = replaceCalls(formula, calls, () => '0');
  const parsed = parseFormula(rest, FORMULA_LIMITS.completed);
  return parsed.ok ? null : parsed;
}
