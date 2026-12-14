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
 * - `times=F` rolls the table as many times as the formula `F` comes to
 *   (`times=1d5+3` for four to eight gems), and adds the results.
 * - `dice=F` rolls the table with the dice of `F` (`dice=1d100`) instead of the
 *   template's.
 *
 * The options follow the name and key in any order. A call that names an option
 * twice, or one the parser refuses, is no call. Everything else in the formula is
 * dice and numbers as the dice parser reads them. Pure.
 */

import { FORMULA_LIMITS, parseFormula, type FormulaError } from '../parseFormula';

export interface TableCall {
  /** The lookup's name, or the start of the names of its per-total lookups. */
  readonly name: string;
  /** The row read in the lookup for the total; absent where the total is the row. */
  readonly key?: string;
  /** The dice alone at or above this roll the table again. */
  readonly crit?: number;
  /** How many times the table is rolled: a formula the dice parser reads. */
  readonly times?: string;
  /** The dice the table is rolled with, where not the template's: a formula that rolls dice. */
  readonly dice?: string;
  /** Where the call starts and ends in the formula. */
  readonly at: number;
  readonly end: number;
}

const CALL = /(?<![\p{L}\p{N}_])table\(([^()\n]{1,100})\)/giu;
const NAME = /^[\p{L}_][\p{L}\p{N}_-]{0,63}$/u;
const KEY = /^[\p{L}\p{N}_.-]{1,32}$/u;
const OPTION = /^(crit|times|dice)\s*=\s*(.+)$/;

type Options = Pick<TableCall, 'crit' | 'times' | 'dice'>;

/** An option's value, or null where the option refuses it. */
function optionValue(name: string, value: string): number | string | null {
  if (name === 'crit') return /^\d{1,4}$/.test(value) ? Number(value) : null;
  const parsed = parseFormula(value.replace(/\s+/g, ''));
  if (!parsed.ok) return null;
  return name === 'dice' && !parsed.terms.some((term) => term.kind === 'dice') ? null : value.replace(/\s+/g, '');
}

/** The call written between the brackets, or null where it is none. */
function readCall(inside: string): Omit<TableCall, 'at' | 'end'> | null {
  const [name = '', ...rest] = inside.split(',').map((part) => part.trim());
  if (!NAME.test(name)) return null;
  let key: string | undefined;
  const options: Record<string, number | string> = {};
  for (const [index, part] of rest.entries()) {
    const option = OPTION.exec(part);
    if (!option) {
      if (index !== 0 || !KEY.test(part)) return null;
      key = part;
      continue;
    }
    const [, optionName = '', written = ''] = option;
    const value = optionValue(optionName, written.trim());
    if (value === null || Object.hasOwn(options, optionName)) return null;
    options[optionName] = value;
  }
  return { name, ...(key !== undefined && { key }), ...(options as Options) };
}

/** The table calls of `formula`, in order. */
export function tableCalls(formula: string): TableCall[] {
  return [...formula.matchAll(CALL)].flatMap((match) => {
    const call = readCall(match[1]!);
    return call ? [{ ...call, at: match.index, end: match.index + match[0].length }] : [];
  });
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
