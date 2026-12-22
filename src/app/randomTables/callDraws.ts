/**
 * The rows a call to a linked table draws (`tableCalls.ts`). A plain call
 * rolls the table as `rollTable` does. A call with a modifier, a number to
 * read (`at=`) or other dice (`roll=`) works out a number instead: a total past
 * either end of the table reads the nearest row, and a table without a roll
 * column is read by row number, its first row 1. Without repeats, a number
 * whose row came up already is rolled again a bounded number of times. Pure.
 */

import { rollFormula } from '../tools/diceFormula';
import type { ParsedFormula } from '../tools/parseFormula';
import { rollDie } from './dieOdds';
import { TABLE_LIMITS, type RandomTable, type TableRow } from './tableModel';
import { rollTable, type TableDraw } from './tableRoller';

export interface CallDrawOptions {
  count: number;
  unique: boolean;
  /** Rows that never come up: the row that rolls its own table again. */
  exclude?: ReadonlySet<TableRow>;
  random: () => number;
  modifier?: ParsedFormula | undefined;
  at?: ParsedFormula | undefined;
  roll?: ParsedFormula | undefined;
}

/** Rolls of a number before a row that came up already gives up its turn. */
const TRIES = 20;

/** The lowest and highest numbers any row answers. */
function bounds(rows: readonly TableRow[]): { low: number; high: number } {
  const ranges = rows.flatMap((row) => row.ranges);
  return { low: Math.min(...ranges.map((range) => range.min)), high: Math.max(...ranges.map((range) => range.max)) };
}

/** The row that reads `total`, or null for a gap. */
function rowFor(table: RandomTable, total: number): TableRow | null {
  if (!table.hasRollColumn) {
    const position = Math.min(Math.max(total, 1), table.rows.length);
    return table.rows[position - 1] ?? null;
  }
  const { low, high } = bounds(table.rows);
  const clamped = Math.min(Math.max(total, low), high);
  return table.rows.find((row) => row.ranges.some((range) => clamped >= range.min && clamped <= range.max)) ?? null;
}

/** The number one roll of the call comes to. */
function numberFor(table: RandomTable, options: CallDrawOptions): number {
  const { random } = options;
  const base = options.at ? rollFormula(options.at, random).total
    : options.roll ? rollFormula(options.roll, random).total
      : table.hasRollColumn && table.die ? rollDie(table.die, random)
        : 1 + Math.floor(random() * table.rows.length);
  return base + (options.modifier ? rollFormula(options.modifier, random).total : 0);
}

/** One draw of a numbered call; null once no open row came up in `TRIES` rolls. */
function numberedDraw(table: RandomTable, options: CallDrawOptions, drawn: ReadonlySet<TableRow>): TableDraw | null {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const total = numberFor(table, options);
    const row = rowFor(table, total);
    const roll = table.die && table.hasRollColumn ? { roll: { die: table.die.label, total } } : {};
    if (!row || !drawn.has(row)) return { row, ...roll };
    if (options.at) return null;
  }
  return null;
}

/** The draws of one call: `count` of them, fewer when the table is spent. */
export function drawCall(table: RandomTable, options: CallDrawOptions): TableDraw[] {
  const count = Math.min(Math.max(options.count, 0), TABLE_LIMITS.results);
  if (!options.modifier && !options.at && !options.roll) {
    return rollTable(table, { count, noRepeats: options.unique, random: options.random, ...(options.exclude && { exclude: options.exclude }) });
  }
  if (table.rows.length === 0) return [];
  const drawn = new Set<TableRow>(options.exclude);
  const draws: TableDraw[] = [];
  for (let i = 0; i < count; i++) {
    const draw = numberedDraw(table, options, drawn);
    if (!draw) break;
    draws.push(draw);
    if (options.unique && draw.row) drawn.add(draw.row);
  }
  return draws;
}
