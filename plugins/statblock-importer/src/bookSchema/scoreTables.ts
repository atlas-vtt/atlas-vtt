import { conventionalSlots } from '../scanJob/builtInScores';
import { commonOrder } from './commonOrder';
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

const SCORE = /^([+\u2212\u2013-]?(?:0|[1-9]\d*))(?:\s*\(?([+\u2212\u2013-]\d+)\)?)?(?:\s+([+\u2212\u2013-]\d+))?$/;
export const BLANK = /^[\u2014\u2013-]?$/;

/** The numbers of a table's cell, the score first; null where it holds anything else, "07" and a dash for "none" too: a list of numbers has no place to say them. */
export function scoreNumbers(value: string): string[] | null {
  const match = SCORE.exec(value);
  return match ? match.slice(1).filter((each) => each !== undefined) : null;
}

/** The tables of a kind by the property of each cell. */
export function scoreTables(blocks: readonly SchemaBlock[], labels: ReadonlyMap<string, string>): Map<string, ScoreTable> {
  const items = blocks.flatMap((block) => block.items);
  const cells = Map.groupBy(items.filter((item) => item.kind === 'value' && item.table !== undefined), (item) => item.table ?? '');
  const out = new Map<string, ScoreTable>();
  // The table most cells stand in comes first, and its cells as most statblocks print them, whichever was read first.
  for (const [id, own] of [...cells].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))) {
    const properties = commonOrder(blocks.map((block) => block.items.filter((item) => item.kind === 'value' && item.table === id).map((item) => item.property)));
    const numbers = own.map((item) => scoreNumbers(item.value));
    if (properties.length < 3 || properties.some((property) => out.has(property)) || numbers.some((each) => each === null)) continue;
    const columns = Math.max(...numbers.map((each) => each?.length ?? 0));
    const signed = Array.from({ length: columns }, (_, column) => numbers.some((each) => each?.[column]?.startsWith('+')));
    // One plus is printed before all of a column's numbers or before none: "Level 6, Lore +60" are no scores of one table.
    const mixed = signed.some((plus, column) => plus && numbers.some((each) => /^[1-9]/.test(each?.[column] ?? '')));
    if (mixed) continue;
    const table = { id, slots: properties.map((property) => ({ property, label: labels.get(property) ?? '' })), columns, signed };
    for (const property of properties) out.set(property, table);
  }
  return out;
}

/** The table whose cells begin at `at`, in its own order with nothing between them, and how many there are. */
export function tableAt(items: readonly SchemaItem[], at: number, tables: ReadonlyMap<string, ScoreTable>): { readonly table: ScoreTable; readonly cells: number } | null {
  const table = tables.get(items[at]?.property ?? '');
  if (!table) return null;
  // Another statblock's cell under the same label may hold more than the table has columns for.
  // Nor does the table say a plus it has none of, or leave one out.
  const agrees = (number: string, column: number): boolean => (table.signed[column] === true ? !/^[1-9]/.test(number) : !number.startsWith('+'));
  const fits = (item: SchemaItem | undefined): boolean => {
    const numbers = item ? scoreNumbers(item.value) : null;
    return numbers !== null && numbers.length <= table.columns && numbers.every(agrees);
  };
  const rankOf = (item: SchemaItem | undefined): number => (fits(item) ? table.slots.findIndex((slot) => slot.property === item?.property) : -1);
  let cells = 1;
  while (rankOf(items[at + cells]) > rankOf(items[at + cells - 1])) cells++;
  return cells >= 3 && rankOf(items[at]) >= 0 ? { table, cells } : null;
}

/** The slots Atlas's own templates give a table with these labels, if one has them. */
export function knownSlots(labels: readonly string[]): { readonly key: string; readonly slotKeys: readonly string[] } | null {
  const known = conventionalSlots('stats', labels.length);
  const same = known?.slots?.every((slot, at) => slot.toLowerCase() === labels[at]?.toLowerCase().replace(/[.:]$/, '')) === true;
  return same && known?.slotKeys ? { key: 'stats', slotKeys: known.slotKeys } : null;
}
