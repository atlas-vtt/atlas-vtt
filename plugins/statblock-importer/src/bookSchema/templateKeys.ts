import { labelToKey } from '../atlasModel/statblocks/model/fieldKeys';
import { isList, knownSlots, type PropertyPlan, type ScoreTable } from './propertyPlan';

/** The frontmatter key of each property, by a rule from what the property is, so it never depends on which statblock was read first. */

/** Keys a book's notes use already, by property: they stay as they are. */
export type KeptKeys = Readonly<Record<string, string>>;

/** The property a table's scores are kept under, and those of the numbers printed beside them. */
export const tableProperty = (table: ScoreTable, column = 0): string => `table:${table.id}${column > 0 ? `:${column}` : ''}`;

/** What a property is called before it is made a key: its label, its section, or the place it stands in. */
function wordsFor(property: string, plan: PropertyPlan): string {
  if (isList(property)) return property.slice('entries:'.length) || 'entries';
  const label = plan.labels.get(property);
  if (label) return label;
  const [, , anchor = '', nth = '0'] = /^(text:)(.*):(\d+)$/.exec(property) ?? [];
  const after = anchor.replace(/^\w+:/, '') || 'start';
  return `after ${after}${nth === '0' ? '' : ` ${Number(nth) + 1}`}`;
}

function tableWords(table: ScoreTable): string {
  const labels = table.slots.map((slot) => slot.label);
  return knownSlots(labels)?.key ?? `${labels[0] ?? ''} to ${labels.at(-1) ?? ''}`;
}

/** The keys of a kind's properties. Properties that would share one are told apart in the order of their ids, not in the order they were met. */
export function keysOf(plan: PropertyPlan, kept: KeptKeys): Map<string, string> {
  const words = new Map<string, string>();
  for (const property of plan.order) {
    const table = plan.scores.get(property);
    if (table) for (let column = 0; column < table.columns; column++) words.set(tableProperty(table, column), `${tableWords(table)}${column > 0 ? ` ${column + 1}` : ''}`);
    else if (!property.startsWith('heading:')) words.set(property, wordsFor(property, plan));
  }
  const keys = new Map<string, string>();
  for (const property of words.keys()) if (kept[property] !== undefined) keys.set(property, kept[property]);
  const taken = new Set(['name', 'image', ...Object.values(kept)]);
  for (const property of [...words.keys()].filter((each) => !keys.has(each)).sort()) {
    const key = labelToKey(words.get(property) ?? '', taken);
    taken.add(key);
    keys.set(property, key);
  }
  return keys;
}
