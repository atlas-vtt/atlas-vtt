import { bookLine } from './bookText.ts';
import { MAX_FORMULA } from './dice.ts';
import { isRecord } from './shape.ts';
import { isFieldKey } from './sheetValues.ts';
import { MAX_TOKEN_VALUE } from './tokenUI.ts';

/** A roll a value offers: undefined for none, null when it is malformed. */
export function parseRoll(value: unknown): string | null | undefined {
  return value === undefined ? undefined : bookLine(value, MAX_FORMULA);
}

/** The rolls of a table's cells, shaped as its cells (null for a cell that rolls nothing); undefined for none, null when malformed. */
export function parseCellRolls(value: unknown, cells: readonly (readonly unknown[])[]): (string | null)[][] | null | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length !== cells.length) return null;
  const rows: (string | null)[][] = [];
  for (const [index, row] of value.entries()) {
    if (!Array.isArray(row) || row.length !== cells[index]?.length) return null;
    const rolls = row.map((roll) => (roll === null ? null : parseRoll(roll) ?? undefined));
    if (rolls.some((roll) => roll === undefined)) return null;
    rows.push(rolls as (string | null)[]);
  }
  return rows;
}

/**
 * A value a player may add to their next roll, by an id that stays while its number changes. `number`
 * is its number where its text only dresses it ("3 PB"); a list of pairs names none, each pair adds its own.
 */
export interface SheetAdds {
  readonly id: string;
  readonly number?: number;
}

/** What of a value adds to rolls; one this page cannot read is left out, never the value. */
export function parseAdds(value: unknown): SheetAdds | undefined {
  if (!isRecord(value) || !isFieldKey(value.id)) return undefined;
  const { number } = value;
  return { id: value.id, ...(typeof number === 'number' && Number.isInteger(number) && Math.abs(number) <= MAX_TOKEN_VALUE && { number }) };
}
