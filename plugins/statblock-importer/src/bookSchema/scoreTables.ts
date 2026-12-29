import { conventionalSlots } from '../scanJob/builtInScores';
import type { SchemaBlock, SchemaItem } from './schemaTypes';

/** Printed tables whose cells are numbers ("STR 18 +4"), as one field of scores with a column for each number beside the score. */

export interface ScoreTable {
  readonly id: string;
  /** The cells' properties, left to right, with the label most statblocks print. */
  readonly slots: readonly { readonly property: string; readonly label: string }[];
  readonly columns: number;
  /** Per column (the score first) whether a plus is printed before its numbers. */
  readonly signed: readonly boolean[];
}

const SCORE = /^([+\u2212\u2013-]?\d+)(?:\s*\(?([+\u2212\u2013-]\d+)\)?)?(?:\s+([+\u2212\u2013-]\d+))?$/;
export const BLANK = /^[\u2014\u2013-]?$/;

/** The numbers of a table's cell, the score first; null where it holds more than numbers. */
export function scoreNumbers(value: string): (string | null)[] | null {
  if (BLANK.test(value)) return [null];
  const match = SCORE.exec(value);
  return match ? match.slice(1).filter((each) => each !== undefined) : null;
}

/** The tables of a kind by the property of each cell. */
export function scoreTables(blocks: readonly SchemaBlock[], labels: ReadonlyMap<string, string>): Map<string, ScoreTable> {
  const items = blocks.flatMap((block) => block.items);
  const twice = new Set(blocks.flatMap((block) => block.items.map((item) => item.property).filter((property, at, all) => all.indexOf(property) < at)));
  const cells = Map.groupBy(items.filter((item) => item.kind === 'value' && item.table !== undefined), (item) => item.table ?? '');
  const out = new Map<string, ScoreTable>();
  for (const [id, own] of cells) {
    const properties = [...new Set(own.map((item) => item.property))];
    const numbers = items.filter((item) => properties.includes(item.property)).map((item) => scoreNumbers(item.value));
    if (properties.length < 3 || properties.some((property) => twice.has(property) || out.has(property)) || numbers.some((each) => each === null)) continue;
    const columns = Math.max(...numbers.map((each) => each?.length ?? 0));
    const signed = Array.from({ length: columns }, (_, column) => numbers.some((each) => each?.[column]?.startsWith('+')));
    const table = { id, slots: properties.map((property) => ({ property, label: labels.get(property) ?? '' })), columns, signed };
    for (const property of properties) out.set(property, table);
  }
  return out;
}

/** The table whose cells begin at `at`, in its own order with nothing between them, and how many there are. */
export function tableAt(items: readonly SchemaItem[], at: number, tables: ReadonlyMap<string, ScoreTable>): { readonly table: ScoreTable; readonly cells: number } | null {
  const table = tables.get(items[at]?.property ?? '');
  if (!table) return null;
  const rankOf = (item: SchemaItem | undefined): number => table.slots.findIndex((slot) => slot.property === item?.property);
  let cells = 1;
  while (rankOf(items[at + cells]) > rankOf(items[at + cells - 1])) cells++;
  return cells >= 3 ? { table, cells } : null;
}

/** The slots Atlas's own templates give a table with these labels, if one has them. */
export function knownSlots(labels: readonly string[]): { readonly key: string; readonly slotKeys: readonly string[] } | null {
  const known = conventionalSlots('stats', labels.length);
  const same = known?.slots?.every((slot, at) => slot.toLowerCase() === labels[at]?.toLowerCase().replace(/[.:]$/, '')) === true;
  return same && known?.slotKeys ? { key: 'stats', slotKeys: known.slotKeys } : null;
}
