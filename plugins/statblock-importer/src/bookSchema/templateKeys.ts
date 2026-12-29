import { labelToKey } from '../atlasModel/statblocks/model/fieldKeys';
import { tableProperty } from './placedUnits';
import type { Home, PropertyPlan } from './propertyPlan';
import { knownSlots, type ScoreTable } from './scoreTables';

/** The frontmatter key of each property, by a rule from what the property is, so it never depends on which statblock was read first. */

/** Keys a book's notes use already, by property: they stay as they are. */
export type KeptKeys = Readonly<Record<string, string>>;

/** What a property is called before it is made a key: its label, or the place it stands in. */
function wordsFor(property: string, labels: PropertyPlan['labels']): string {
  const label = labels.get(property);
  if (label) return label;
  const [, anchor = '', nth = '0'] = /^text:(.*):(\d+)$/.exec(property) ?? [];
  return `after ${placeOf(anchor)}${nth === '0' ? '' : ` ${Number(nth) + 1}`}`;
}

/** "label:hit points" as "hit points", whatever nests in it. */
const placeOf = (property: string): string => property.replace(/^(?:(?:text|label|heading|columns|table):)+/, '').replace(/:\d+$/, '') || 'start';

/** What a slot behind a table or lines set as printed is called by: the field they stand behind. */
const BESIDE = /^(?:(?:grid|cells|lines|pieces|entries):(?:behind )?)+/;

function tableWords(table: ScoreTable): string {
  const labels = table.slots.map((slot) => slot.label);
  return knownSlots(labels)?.key ?? `${labels[0] ?? ''} to ${labels.at(-1) ?? ''}`;
}

function wordsOf(home: Home, labels: PropertyPlan['labels']): (readonly [property: string, words: string])[] {
  if (home.kind === 'heading') return [];
  if (home.kind === 'listed') return [[home.id, home.label]];
  if (home.kind === 'slot') return [[home.id, home.heading || `after ${placeOf(home.behind.replace(BESIDE, ''))}`]];
  if (home.kind === 'scores') return Array.from({ length: home.table.columns }, (_, column) => [tableProperty(home.table, column), `${tableWords(home.table)}${column > 0 ? ` ${column + 1}` : ''}`] as const);
  return [[home.id, wordsFor(home.id, labels)]];
}

/** The keys of a kind's properties. Properties that would share one are told apart in the order of their ids, not in the order they were met. */
export function keysOf(plan: PropertyPlan, kept: KeptKeys): Map<string, string> {
  const words = new Map(plan.homes.flatMap((home) => wordsOf(home, plan.labels)));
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
