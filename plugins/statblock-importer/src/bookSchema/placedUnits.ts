import { commonOrder, keptInOrder, type Placed } from './commonOrder';
import type { SchemaBlock, SchemaItem, TokenValues } from './schemaTypes';
import { tableAt, type ScoreTable } from './scoreTables';
import { LISTED } from './tokenValues';

/**
 * Which pieces of a statblock are fields, and which stand between them. A piece the siblings print too, in the order
 * most of them print it, is a field; every other stays where it was read, in the slot behind the field before it.
 */

export interface Unit {
  readonly items: readonly SchemaItem[];
  readonly table: ScoreTable | null;
  /** The field it is, or null for one that stands in a slot. */
  readonly field: string | null;
}

/** The first slot of a sheet stands behind the name. */
export const START = 'name';

const isLine = (item: SchemaItem | undefined): boolean => item?.kind === 'text';
export const isOver = (id: string): boolean => id.startsWith('heading:') || id.startsWith('columns:');

/** The property a table's scores are kept under, and those of the numbers printed beside them. */
export const tableProperty = (table: ScoreTable, column = 0): string => `table:${table.id}${column > 0 ? `:${column}` : ''}`;

/** What a sheet shows under the name. What holds no letter, number or dash is an ornament. */
export function printedItems({ items }: SchemaBlock): SchemaItem[] {
  const name = items.findIndex((item) => item.kind === 'name');
  return items.filter((item, at) => at !== name && (item.kind !== 'text' || /[\p{L}\p{N}\u2014\u2013-]/u.test(item.value)));
}

/** The statblock cut into units, its name left out: a printed table of scores is one. */
export function unitsOf(block: SchemaBlock, tables: ReadonlyMap<string, ScoreTable>): Unit[] {
  const items = printedItems(block);
  const units: Unit[] = [];
  for (let at = 0; at < items.length;) {
    const found = tableAt(items, at, tables);
    const own = items.slice(at, at + (found?.cells ?? 1));
    const [first] = own;
    // A label with nothing behind it shows only as a line: an empty field hides.
    const listed = first === undefined || first.kind === 'name' || first.property.startsWith('entries:') || (first.kind === 'value' && first.value === '');
    units.push({ items: own, table: found?.table ?? null, field: found ? tableProperty(found.table) : listed ? null : first.property });
    at += own.length;
  }
  return units;
}

/** What it costs to leave a unit out of its field: what a token takes must have one, a line of text need not. */
function weightOf(unit: Unit, taken: ReadonlySet<string>): number {
  const [first] = unit.items;
  if (first && taken.has(first.property)) return 1000;
  if (unit.table) return 10 * unit.items.length;
  return isLine(first) ? 4 : first?.kind === 'heading' ? 6 : 10;
}

/** The properties a token takes its numbers from in this statblock, those that are a whole value. */
export function takenBy(tokens: TokenValues | undefined): Set<string> {
  return new Set((['hit-points', 'armour', 'initiative'] as const).flatMap((role) => (tokens?.[role]?.value && !tokens[role].property.includes(LISTED) ? [tokens[role].property] : [])));
}

/** With fewer statblocks than this nothing is rare. */
const TELLING = 4;

/** The ids worth a field: what more than a stray statblock prints, and whatever a token takes. */
function worthy(rows: readonly (readonly Unit[])[], taken: readonly ReadonlySet<string>[]): (row: readonly Unit[], at: number) => boolean {
  const seen = new Map<string, number>();
  for (const row of rows) for (const id of new Set(row.flatMap((unit) => unit.field ?? []))) seen.set(id, (seen.get(id) ?? 0) + 1);
  const many = rows.length >= TELLING;
  const scarce = many ? Math.max(1, Math.floor(0.05 * rows.length)) : 0;
  const wanted = new Set(taken.flatMap((own) => [...own]));
  return (row, at) => {
    const id = row[at]?.field ?? null;
    if (id === null) return false;
    if (wanted.has(id)) return true;
    const count = seen.get(id) ?? 0;
    if (!isLine(row[at]?.items[0])) return count > scarce;
    // What stands under a heading is the heading's.
    if (id.startsWith('text:heading:') || id.startsWith('text:columns:')) return false;
    // Lines of text one after the other read as one text, unless the siblings have the same ones there.
    return (many && count >= 0.5 * rows.length) || (count > scarce && !isLine(row[at - 1]?.items[0]) && !isLine(row[at + 1]?.items[0]));
  };
}

export interface PlacedUnits {
  /** The fields and headings in the order of the sheet. */
  readonly order: readonly string[];
  /** Per statblock its units in printed order; the fields among them keep to `order`. */
  readonly rows: readonly (readonly Unit[])[];
}

export function placeUnits(blocks: readonly SchemaBlock[], tokens: readonly TokenValues[], tables: ReadonlyMap<string, ScoreTable>): PlacedUnits {
  const taken = blocks.map((_, at) => takenBy(tokens[at]));
  const all = blocks.map((block) => unitsOf(block, tables));
  const worth = worthy(all, taken);
  const rows = all.map((row) => row.map((unit, at) => (worth(row, at) ? unit : { ...unit, field: null })));
  const order = commonOrder(rows.map((row) => row.flatMap((unit) => unit.field ?? [])));
  const ranks = new Map(order.map((id, at) => [id, at]));
  const placed = rows.map((row, block) => {
    const kept = keptInOrder(row.map((unit): Placed | null => (unit.field === null ? null : { id: unit.field, weight: weightOf(unit, taken[block] ?? new Set()) })), ranks);
    return row.map((unit, at) => (kept.has(at) ? unit : { ...unit, field: null }));
  });
  return { order, rows: placed };
}

/** Per unit of a statblock, the field it stands behind. */
export function standsBehind(row: readonly Unit[]): string[] {
  let last = START;
  return row.map((unit) => {
    const before = last;
    last = unit.field ?? last;
    return before;
  });
}
