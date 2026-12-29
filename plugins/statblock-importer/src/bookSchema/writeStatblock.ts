import type { FieldValue } from '../atlasModel/statblocks/model/templateTypes';
import { numberOf } from './numberText';
import { tableProperty } from './placedUnits';
import type { Home, PropertyPlan } from './propertyPlan';
import type { PrintedPlace, SchemaBlock, SchemaItem } from './schemaTypes';
import { scoreNumbers, type ScoreTable } from './scoreTables';
import { namedNumbers } from './valueParts';

/** One statblock's values under the keys of its kind's template, each with where it was read and why it is doubted. */

export interface WrittenDoubt {
  /** `key`, or `key.2` for one entry or score. */
  readonly path: string;
  readonly reason: string;
}

export interface SchemaStatblock {
  readonly fields: Readonly<Record<string, FieldValue>>;
  readonly doubts: readonly WrittenDoubt[];
  readonly places: Readonly<Record<string, readonly PrintedPlace[]>>;
  /** The items each value was written of, for its numbers to be held against theirs. */
  readonly items: Readonly<Record<string, readonly SchemaItem[]>>;
}

/** A whole number as one, without the stop that ends its sentence; a plus or a leading nought is kept by keeping the text. */
function asNumber(text: string): FieldValue {
  const said = text.replace(/^([+\u2212\u2013-]?\d+(?:d\d+(?:[+\u2212\u2013-]\d+)?)?)\.$/, '$1');
  return /^(0|-?[1-9]\d{0,5})$/.test(said) ? Number(said) : said;
}

/** The name an entry's cell goes by inside the entry, from its column's name. */
export const cellKey = (column: string): string => column.toLowerCase().replace(/%/g, 'percent').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || 'value';

/** The table whose lines a slot holds: the one its columns' names stand over. */
export const tableOver = (home: Home): string | null => (home.kind === 'slot' && home.behind.startsWith('columns:') ? home.behind.slice('columns:'.length) : null);

function entryOf(item: SchemaItem, table: string | null): Record<string, FieldValue> {
  if (item.kind === 'heading') return { name: `${item.label ?? ''} ${item.value}`.trim(), desc: '' };
  if (item.label === null) return { desc: item.value };
  if (table !== null && item.table === table && item.parts.length > 0) return { name: item.label, ...Object.fromEntries(item.parts.map((part) => [cellKey(part.label ?? ''), part.value])), desc: '' };
  return { name: item.label, desc: item.value };
}

class Statblock {
  readonly fields: Record<string, FieldValue> = {};
  readonly doubts: WrittenDoubt[] = [];
  readonly places: Record<string, readonly PrintedPlace[]> = {};
  readonly items: Record<string, readonly SchemaItem[]> = {};

  /** Notes what the reading knows of a value once it is written. */
  private mark(path: string, item: SchemaItem): void {
    this.places[path] = [...(this.places[path] ?? []), ...item.places];
    this.items[path] = [...(this.items[path] ?? []), item];
    if (item.doubt !== null) this.doubts.push({ path, reason: item.doubt });
  }

  put(key: string, item: SchemaItem, pairs: boolean): void {
    const said = item.kind === 'entry' ? `${item.label ?? ''} ${item.value}`.trim() : item.value;
    const named = pairs ? namedNumbers(said) : null;
    this.fields[key] = named ? named.map(([name, number]) => ({ [name]: numberOf(number) })) : asNumber(said);
    this.mark(key, item);
  }

  /** A line under the lines there are. */
  line(key: string, item: SchemaItem): void {
    const held = this.fields[key];
    this.fields[key] = typeof held === 'string' ? `${held}\n${item.value}` : item.value;
    this.mark(key, item);
  }

  /** A table with columns of its own, or with none that have names. */
  table(key: string, item: SchemaItem): void {
    const cells = (item.grid?.rows ?? []).map((row) => row.map((cell) => (cell === null ? null : asNumber(cell))));
    this.fields[key] = item.grid?.columns ? { columns: [...item.grid.columns], rows: cells } : cells;
    this.mark(key, item);
  }

  add(key: string, item: SchemaItem, table: string | null): void {
    const held = this.fields[key];
    const list = Array.isArray(held) ? held : [];
    this.fields[key] = [...list, entryOf(item, table)];
    this.mark(`${key}.${list.length}`, item);
  }

  score(table: ScoreTable, slot: number, item: SchemaItem, keyOf: (property: string) => string): void {
    const [score, ...beside] = scoreNumbers(item.value) ?? [];
    const key = keyOf(tableProperty(table));
    const held = this.fields[key];
    const scores = Array.isArray(held) ? [...held] : table.slots.map(() => null);
    scores[slot] = score === undefined ? null : numberOf(score);
    this.fields[key] = scores;
    this.mark(`${key}.${slot}`, item);
    beside.forEach((number, at) => {
      const column = keyOf(tableProperty(table, at + 1));
      const pairs = this.fields[column] as Record<string, FieldValue> | undefined;
      const name = slotKeyOf(table, slot);
      this.fields[column] = { ...pairs, [name]: numberOf(number) };
      this.mark(`${column}.${name}`, item);
    });
  }
}

/** What a table's second numbers are kept under: the slot's label, small. */
export const slotKeyOf = (table: ScoreTable, slot: number): string => cellKey(table.slots[slot]?.label ?? '');

/** The statblock `at` of the plan's. */
export function writeStatblock(block: SchemaBlock, at: number, plan: PropertyPlan, keys: ReadonlyMap<string, string>): SchemaStatblock {
  const out = new Statblock();
  const homes = new Map(plan.homes.map((home) => [home.id, home]));
  const keyOf = (property: string): string => keys.get(property) ?? 'field';
  const name = block.items.find((item) => item.kind === 'name');
  if (name) out.put('name', name, false);
  for (const { home: id, unit } of plan.written[at] ?? []) for (const item of unit.items) {
    const home = homes.get(id);
    if (home?.kind === 'scores') out.score(home.table, home.table.slots.findIndex((slot) => slot.property === item.property), item, keyOf);
    else if (home?.kind === 'slot' && home.grid) out.table(keyOf(id), item);
    else if (home?.kind === 'slot' && home.plain) out.line(keyOf(id), item);
    else if (home?.kind === 'slot') out.add(keyOf(id), item, tableOver(home));
    else if (home?.kind === 'field') out.put(keyOf(id), item, home.pairs !== null);
  }
  for (const home of plan.homes) {
    const value = home.kind === 'listed' ? home.values[at] : null;
    if (value) out.fields[keyOf(home.id)] = asNumber(value);
  }
  // A name is text, whatever it says.
  return { fields: { ...out.fields, name: name?.value ?? '' }, doubts: out.doubts, places: out.places, items: out.items };
}
