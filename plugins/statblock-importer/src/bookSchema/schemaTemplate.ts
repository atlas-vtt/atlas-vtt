import type { FieldValue, StatblockTemplate, TemplateField } from '../atlasModel/statblocks/model/templateTypes';
import { labelToKey } from '../atlasModel/statblocks/model/fieldKeys';
import { fieldTypeOf, freshTemplate } from '../scanJob/templateDraft';
import type { SchemaBlock, SchemaItem } from './schemaTypes';

/**
 * The book's schema as an Atlas template, and each statblock's values under its keys: a labelled value is a field of
 * its own named as printed, the entries under a heading are one list, a line without a label is a text in its place.
 */

export interface SchemaTemplate {
  readonly template: StatblockTemplate;
  readonly statblocks: readonly Record<string, FieldValue>[];
  /** Per statblock the values the reading is not sure of: `key`, or `key.index` for one entry of a list. */
  readonly doubts: readonly (readonly string[])[];
}

const NUMBER = /^[+-]?\d{1,6}$/;

/** What an item's field is called: its printed label, its heading, or none for a line that has neither. */
function labelOf(item: SchemaItem): string {
  if (item.kind === 'value') return item.label ?? '';
  if (item.property.startsWith('entries:')) return item.heading ?? 'Traits';
  return '';
}

/** The properties of all statblocks in the order the book prints them: one first seen later stands behind the one it followed. */
function ordered(blocks: readonly SchemaBlock[]): string[] {
  const order: string[] = [];
  for (const { items } of blocks) {
    let after = -1;
    for (const item of items) {
      const known = order.indexOf(item.property);
      if (known < 0) order.splice(++after, 0, item.property);
      else after = known;
    }
  }
  return order;
}

export function schemaTemplate(name: string, blocks: readonly SchemaBlock[], random: () => number = Math.random): SchemaTemplate {
  const properties = ordered(blocks).filter((property) => property !== 'name' && !property.startsWith('heading:'));
  const keys = new Map<string, string>();
  const first = new Map<string, SchemaItem>();
  for (const { items } of blocks) for (const item of items) if (!first.has(item.property)) first.set(item.property, item);
  for (const property of properties) {
    const item = first.get(property);
    if (item) keys.set(property, labelToKey(labelOf(item) || 'Text', ['name', 'image', ...keys.values()]));
  }
  const doubts = blocks.map((): string[] => []);
  const statblocks = blocks.map(({ items }, at) => {
    const values: Record<string, FieldValue> = { name: items.find((item) => item.kind === 'name')?.value ?? '' };
    if (items.some((item) => item.kind === 'name' && item.doubt !== null)) doubts[at]?.push('name');
    for (const item of items) {
      const key = keys.get(item.property);
      if (key === undefined) continue;
      const held = values[key];
      if (item.doubt !== null) doubts[at]?.push(Array.isArray(held) || item.property.startsWith('entries:') ? `${key}.${Array.isArray(held) ? held.length : 0}` : key);
      if (item.kind === 'entry' && item.property.startsWith('entries:')) values[key] = [...(Array.isArray(held) ? held : []), { name: item.label ?? '', desc: item.value }];
      else {
        const said = item.kind === 'entry' ? `${item.label ?? ''} ${item.value}`.trim() : item.value;
        // A label printed twice in one statblock keeps both values.
        values[key] = held === undefined ? (NUMBER.test(said) ? Number(said) : said) : `${typeof held === 'object' ? JSON.stringify(held) : String(held)}\n${said}`;
      }
    }
    return values;
  });
  const fields = properties.flatMap((property): TemplateField[] => {
    const key = keys.get(property);
    const item = first.get(property);
    if (key === undefined || !item) return [];
    return [{ key, label: labelOf(item), type: fieldTypeOf(statblocks.flatMap((values) => values[key] ?? [])) }];
  });
  return { template: freshTemplate(name, fields, random), statblocks, doubts };
}
