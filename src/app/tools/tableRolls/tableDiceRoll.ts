/**
 * A roll with table calls as the dice tool makes it: the template's dice for
 * each table, all thrown together, and a total read off the tables. Its
 * constants are no modifier of its dice, so it is never `linear`. The dice
 * tool decides its critical, by the dice of its first roll on a table.
 */

import { rollingRules } from '../../gameSystems/diceSets';
import { readRollCell } from '../../randomTables/dieRanges';
import { lookupRow } from '../../statblocks/expressions/filters';
import type { DiceRollResult } from '../../types/diceTypes';
import type { DiceRules } from '../../types/diceRulesTypes';
import type { RolledWithSet, RollingDice } from '../../types/diceSetTypes';
import { completeFormula } from '../completeFormula';
import type { RolledDie } from '../diceFormula';
import type { DiceRollInputs } from '../DiceTool';
import { rollTableFormula, type TableRollContext } from './rollTableFormula';
import { tableFormulaProblem } from './tableCalls';

/** A statblock template's lookup tables: name, then row, then the row's text. */
export type TableLookups = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** The row of `table` whose range (`01-15`, `96+`) holds the total `row`, as a note table reads its roll column. */
function rangeRow(table: Readonly<Record<string, string>>, row: string): string | undefined {
  if (!/^-?\d{1,9}$/.test(row)) return undefined;
  const total = Number(row);
  const found = Object.entries(table).find(([key]) => readRollCell(key)?.some((range) => range.min <= total && total <= range.max));
  return found?.[1];
}

/** The cell reader of `lookups`, finding a row as a pattern's `lookup` filter does, else a total by the range it falls in. */
function cellsOf(lookups: TableLookups): TableRollContext['cell'] {
  return (table, row) => {
    if (!Object.hasOwn(lookups, table)) return undefined;
    const rows = lookups[table]!;
    return lookupRow(rows, row) ?? rangeRow(rows, row);
  };
}

/** A table roll before the dice tool decides its critical. */
export interface TableDiceRoll {
  result: Omit<DiceRollResult, 'crit'>;
  /** The dice of the first roll on a table. */
  first: RolledDie[];
}

/**
 * Rolls `formula`, which holds table calls, on `lookups` with the dice of `rules`. A formula the
 * parser refuses around its calls is reported to `inputs.onFormulaError` before anything is rolled,
 * and rolls nothing (null). `shown` names the set on the result, where it is not the collection's own.
 */
export function rollTableDice(
  formula: string, rules: DiceRules | RollingDice, lookups: TableLookups, inputs: DiceRollInputs, shown?: RolledWithSet,
): TableDiceRoll | null {
  const problem = tableFormulaProblem(formula);
  const dice = completeFormula('', rules);
  const refused = problem ?? (dice.ok ? null : dice);
  if (refused || !dice.ok) {
    if (refused) inputs.onFormulaError(refused);
    return null;
  }
  const rolling = rollingRules(rules);
  const rolled = rollTableFormula(formula, {
    cell: cellsOf(lookups), dice: dice.parsed, rules: rolling, looks: rolling.dice, random: inputs.random,
  });
  if (!('steps' in rolled)) {
    inputs.onFormulaError(rolled);
    return null;
  }
  const result: Omit<DiceRollResult, 'crit'> = {
    id: inputs.rollId(),
    timestamp: Date.now(),
    formula,
    rolls: rolled.rolls,
    modifiers: 0,
    total: rolled.total,
    linear: false,
    tableSteps: rolled.steps,
    ...(rolled.stopped && { tableStopped: rolled.stopped }),
    player: inputs.roller(),
    ...(shown && { diceSet: shown }),
  };
  return { result, first: rolled.first };
}
