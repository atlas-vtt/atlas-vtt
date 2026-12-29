import type { FieldValue } from '../atlasModel/statblocks/model/templateTypes';
import { numberOf } from './numberText';
import { isList, scoreNumbers, type PropertyPlan, type ScoreTable } from './propertyPlan';
import type { PrintedPlace, SchemaBlock, SchemaItem } from './schemaTypes';
import { tableProperty } from './templateKeys';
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
}

/** A whole number as one; a plus or a leading nought is kept by keeping the text. */
const asNumber = (text: string): FieldValue => (/^(0|-?[1-9]\d{0,5})$/.test(text) ? Number(text) : text);

/** The name an entry's cell goes by inside the entry, from its column's name. */
export const cellKey = (column: string): string => column.toLowerCase().replace(/%/g, 'percent').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || 'value';

function entryOf(item: SchemaItem): Record<string, FieldValue> {
  if (item.kind === 'entry' && item.table !== undefined) return { name: item.label ?? '', ...Object.fromEntries(item.parts.map((part) => [cellKey(part.label ?? ''), part.value])), desc: '' };
  return { name: item.label ?? '', desc: item.value };
}

class Statblock {
  readonly fields: Record<string, FieldValue> = {};
  readonly doubts: WrittenDoubt[] = [];
  readonly places: Record<string, readonly PrintedPlace[]> = {};

  /** Notes what the reading knows of a value once it is written. */
  private mark(path: string, item: SchemaItem): void {
    this.places[path] = [...(this.places[path] ?? []), ...item.places];
    if (item.doubt !== null) this.doubts.push({ path, reason: item.doubt });
  }

  put(key: string, item: SchemaItem, pairs: boolean): void {
    const said = item.kind === 'entry' ? `${item.label ?? ''} ${item.value}`.trim() : item.value;
    const named = pairs ? namedNumbers(said) : null;
    this.fields[key] = named ? named.map(([name, number]) => ({ [name]: numberOf(number) })) : asNumber(said);
    this.mark(key, item);
  }

  add(key: string, item: SchemaItem): void {
    const held = this.fields[key];
    const list = Array.isArray(held) ? held : [];
    this.fields[key] = [...list, entryOf(item)];
    this.mark(`${key}.${list.length}`, item);
  }

  score(table: ScoreTable, slot: number, item: SchemaItem, keyOf: (property: string) => string): void {
    const [score = null, ...beside] = scoreNumbers(item.value) ?? [];
    const key = keyOf(tableProperty(table));
    const held = this.fields[key];
    const scores = Array.isArray(held) ? [...held] : table.slots.map(() => null);
    scores[slot] = score === null ? null : numberOf(score);
    this.fields[key] = scores;
    this.mark(`${key}.${slot}`, item);
    beside.forEach((number, at) => {
      const column = keyOf(tableProperty(table, at + 1));
      const pairs = this.fields[column] as Record<string, FieldValue> | undefined;
      const name = slotKeyOf(table, slot);
      this.fields[column] = { ...pairs, [name]: numberOf(number ?? '') };
      this.mark(`${column}.${name}`, item);
    });
  }
}

/** What a table's second numbers are kept under: the slot's label, small. */
export const slotKeyOf = (table: ScoreTable, slot: number): string => cellKey(table.slots[slot]?.label ?? '');

export function writeStatblock(block: SchemaBlock, plan: PropertyPlan, keys: ReadonlyMap<string, string>): SchemaStatblock {
  const out = new Statblock();
  const keyOf = (property: string): string => keys.get(property) ?? 'field';
  for (const item of block.items) {
    if (item.kind === 'heading') continue;
    const table = plan.scores.get(item.property);
    const home = plan.homeOf(item);
    if (item.kind === 'name') out.put('name', item, false);
    else if (table) out.score(table, table.slots.findIndex((slot) => slot.property === item.property), item, keyOf);
    else if (isList(home)) out.add(keyOf(home), item);
    else out.put(keyOf(home), item, plan.pairs.has(home));
  }
  // A name is text, whatever it says.
  const name = block.items.find((item) => item.kind === 'name')?.value ?? '';
  return { fields: { ...out.fields, name }, doubts: out.doubts, places: out.places };
}
