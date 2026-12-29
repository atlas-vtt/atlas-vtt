import { conventionalSlots } from '../scanJob/builtInScores';
import type { SchemaBlock, SchemaItem } from './schemaTypes';
import { namedNumbers } from './valueParts';

/**
 * How the statblocks of a kind are written down: which properties are fields of their own, which are lines of a list
 * (named entries, labels one statblock prints twice, labels hardly any statblock has) and which are one table of numbers.
 * It depends on what is printed alone, not on the order the statblocks come in.
 */

/** A printed table whose cells are numbers: one field of scores, and one more column for each number printed beside the score. */
export interface ScoreTable {
  readonly id: string;
  /** The cells' properties, left to right, with the label most statblocks print. */
  readonly slots: readonly { readonly property: string; readonly label: string }[];
  readonly columns: number;
  /** Per column (the score first) whether a plus is printed before its numbers. */
  readonly signed: readonly boolean[];
}

export interface PropertyPlan {
  /** The properties, headings among them, in the order the book prints them. */
  readonly order: readonly string[];
  readonly labels: ReadonlyMap<string, string>;
  /** The property an item is written under: its own, or its section's list. */
  readonly homeOf: (item: SchemaItem) => string;
  readonly scores: ReadonlyMap<string, ScoreTable>;
  /** Labelled lists of names with a number each, in every statblock ("Stealth +4, Survival +2"), and whether a plus is printed. */
  readonly pairs: ReadonlyMap<string, { readonly signed: boolean }>;
}

export const listOf = (item: SchemaItem): string => `entries:${item.heading === null ? '' : headingKey(item.heading)}`;
export const isList = (property: string): boolean => property.startsWith('entries:');
/** The names over the columns of a printed table: the list of its lines carries them. */
export const isColumns = (property: string): boolean => property.startsWith('columns:');
export const isHeading = (property: string): boolean => property.startsWith('heading:');
const headingKey = (heading: string): string => heading.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}#]+/gu, ' ').trim();

const SCORE = /^([+\u2212\u2013-]?\d+)(?:\s*\(?([+\u2212\u2013-]\d+)\)?)?(?:\s+([+\u2212\u2013-]\d+))?$/;
const BLANK = /^[\u2014\u2013-]?$/;

/** The numbers of a table's cell, the score first; null where it holds more than numbers. */
export function scoreNumbers(value: string): (string | null)[] | null {
  if (BLANK.test(value)) return [null];
  const match = SCORE.exec(value);
  return match ? match.slice(1).filter((each) => each !== undefined) : null;
}

/** One statblock after another in an order of their own content, so the order they were found in decides nothing. */
function canonical(blocks: readonly SchemaBlock[]): SchemaBlock[] {
  const said = (block: SchemaBlock): string => block.items.map((item) => `${item.property} ${item.value}`).join('\n');
  return blocks.map((block) => ({ block, text: said(block) })).sort((a, b) => b.block.items.length - a.block.items.length || (a.text < b.text ? -1 : 1)).map(({ block }) => block);
}

/** The properties in printed order: one that only some statblocks have stands behind the one it follows there. */
function orderOf(blocks: readonly SchemaBlock[], homeOf: (item: SchemaItem) => string): string[] {
  const order: string[] = [];
  for (const { items } of blocks) {
    let after = -1;
    for (const item of items) {
      const home = homeOf(item);
      const known = order.indexOf(home);
      if (known < 0) order.splice(++after, 0, home);
      else after = Math.max(after, known);
    }
  }
  return order;
}

function countedBy(blocks: readonly SchemaBlock[], keyOf: (item: SchemaItem) => string): Map<string, { frames: number; most: number }> {
  const seen = new Map<string, { frames: number; most: number }>();
  for (const { items } of blocks) {
    const own = new Map<string, number>();
    for (const item of items) own.set(keyOf(item), (own.get(keyOf(item)) ?? 0) + 1);
    for (const [key, count] of own) {
      const before = seen.get(key) ?? { frames: 0, most: 0 };
      seen.set(key, { frames: before.frames + 1, most: Math.max(before.most, count) });
    }
  }
  return seen;
}

/** The spelling most statblocks print. */
function usualLabels(blocks: readonly SchemaBlock[]): Map<string, string> {
  const spelled = new Map<string, Map<string, number>>();
  for (const item of blocks.flatMap((block) => block.items)) {
    const label = isColumns(item.property) ? item.label ?? '' : item.kind === 'heading' ? item.value : isList(item.property) ? item.heading ?? '' : item.kind === 'value' ? item.label ?? '' : '';
    const own = spelled.get(item.property) ?? new Map<string, number>();
    spelled.set(item.property, own.set(label, (own.get(label) ?? 0) + 1));
  }
  const usual = new Map([...spelled].map(([property, own]) => [property, [...own].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? '']));
  for (const [property, label] of [...usual]) if (isColumns(property)) usual.set(property.replace('columns:', 'entries:'), label);
  return usual;
}

function scoreTables(blocks: readonly SchemaBlock[], labels: ReadonlyMap<string, string>, single: (property: string) => boolean): Map<string, ScoreTable> {
  const cells = Map.groupBy(blocks.flatMap((block) => block.items).filter((item) => item.kind === 'value' && item.table !== undefined), (item) => item.table ?? '');
  const out = new Map<string, ScoreTable>();
  for (const [id, own] of cells) {
    const properties = [...new Set(own.map((item) => item.property))];
    const all = blocks.flatMap((block) => block.items).filter((item) => properties.includes(item.property));
    const numbers = all.map((item) => scoreNumbers(item.value));
    if (properties.length < 3 || properties.some((property) => !single(property) || out.has(property)) || numbers.some((each) => each === null)) continue;
    const columns = Math.max(...numbers.map((each) => each?.length ?? 0));
    const signed = Array.from({ length: columns }, (_, column) => numbers.some((each) => each?.[column]?.startsWith('+')));
    const table = { id, slots: properties.map((property) => ({ property, label: labels.get(property) ?? '' })), columns, signed };
    for (const property of properties) out.set(property, table);
  }
  return out;
}

function pairLists(blocks: readonly SchemaBlock[]): Map<string, { signed: boolean }> {
  const values = Map.groupBy(blocks.flatMap((block) => block.items).filter((item) => item.kind === 'value'), (item) => item.property);
  const lists = [...values].map(([property, own]) => ({ property, lists: own.filter((item) => !BLANK.test(item.value)).map((item) => namedNumbers(item.value)) }));
  // One name and its number alone ("level 3") is a value; some statblock has to print a list.
  return new Map(lists.flatMap(({ property, lists: own }) => (own.every((each) => each !== null) && own.some((each) => each.length > 1) ? [[property, { signed: own.some((each) => each.some(([, number]) => number.startsWith('+'))) }]] : [])));
}

export function planOf(given: readonly SchemaBlock[]): PropertyPlan {
  const blocks = canonical(given);
  const seen = countedBy(blocks, (item) => item.property);
  const labels = usualLabels(blocks);
  const scarce = blocks.length >= 4 ? Math.max(1, Math.floor(0.05 * blocks.length)) : 0;
  const rare = (property: string): boolean => (seen.get(property)?.frames ?? 0) <= scarce;
  const twice = (property: string): boolean => (seen.get(property)?.most ?? 0) > 1;
  const scores = scoreTables(blocks, labels, (property) => !twice(property));
  const homeOf = (item: SchemaItem): string => {
    const { property } = item;
    if (item.kind === 'name' || item.kind === 'heading' || isList(property) || scores.has(property)) return property;
    return rare(property) || twice(property) ? listOf(item) : property;
  };
  return { order: orderOf(blocks, homeOf).filter((property) => property !== 'name' && !isColumns(property)), labels, homeOf, scores, pairs: pairLists(blocks) };
}

/** The slots Atlas's own templates give a table with these labels, if one has them. */
export function knownSlots(labels: readonly string[]): { readonly key: string; readonly slotKeys: readonly string[] } | null {
  const known = conventionalSlots('stats', labels.length);
  const same = known?.slots?.every((slot, at) => slot.toLowerCase() === labels[at]?.toLowerCase().replace(/[.:]$/, '')) === true;
  return same && known?.slotKeys ? { key: 'stats', slotKeys: known.slotKeys } : null;
}
