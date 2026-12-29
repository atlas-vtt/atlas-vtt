import { keyOf, textOf } from './bookEvidence';
import type { Word } from './frameWords';
import { labelKeys } from './labelKeys';
import { placesOf } from './printedPlaces';
import type { Draft } from './readItems';
import type { SchemaItem } from './schemaTypes';

/** The drafts of a kind's statblocks as items, each under its property: a label's own name, an entry's heading, a line's place after the last label or heading. */

export function clean(text: string): string {
  // "Stun gun \u2013 kept in the cabin": a dash between a label and its words is no part of them.
  return text.replace(/^[\s:.;,|\u2022]+(?!\d)|[\s;,|\u2022]+$/gu, '').replace(/^[\u2013\u2014-]\s+(?=\p{L}{2})/u, '').trim();
}

export interface ItemFacts {
  readonly kind: SchemaItem['kind'];
  readonly property: string;
  readonly label?: string | null;
  readonly value: string;
  readonly heading?: string | null;
  readonly doubt?: string | null;
  readonly table?: string | undefined;
  readonly parts?: SchemaItem['parts'];
  readonly words: readonly Word[];
  readonly sure?: boolean | undefined;
}

export function itemOf({ kind, property, label = null, value, heading = null, doubt = null, table, parts = [], words, sure }: ItemFacts): SchemaItem {
  return { kind, property, label, value, parts, heading, ...(table === undefined ? {} : { table }), doubt: sure ? null : doubt, places: placesOf(words), ...(sure ? { sure } : {}) };
}

const closedByStop = (label: readonly Word[]): boolean => /\.$/.test(textOf(label));

/** How the labels of a kind are named and which of them name a value wherever they stand. */
interface KindLabels {
  readonly keyOf: (label: string) => string;
  /** Labels that name a value in several statblocks, however few set them apart. */
  readonly shared: ReadonlySet<string>;
}

function kindLabels(drafts: readonly (readonly Draft[])[]): KindLabels {
  const labelled = drafts.map((own) => own.filter((draft) => draft.label.length > 0));
  const key = labelKeys(labelled.map((own) => own.map((draft) => textOf(draft.label))));
  const seen = new Map<string, number>();
  for (const own of labelled) for (const each of new Set(own.filter((draft) => !closedByStop(draft.label) && draft.value.length <= 6).map((draft) => key(textOf(draft.label))))) seen.set(each, (seen.get(each) ?? 0) + 1);
  return { keyOf: key, shared: new Set([...seen].filter(([, count]) => count >= Math.max(2, 0.3 * drafts.length)).map(([each]) => each)) };
}

/** Lines that are each a name and a note in brackets ("Tough (+2 health)"): entries, two or more under a heading. */
function bracketed(lines: readonly Draft[]): Draft[] | null {
  const cuts = lines.map((line) => line.value.findIndex((word) => word.text.startsWith('(')));
  const each = lines.length >= 2 && lines.every((line, at) => (cuts[at] ?? -1) > 0 && (cuts[at] ?? 0) <= 5 && /^\p{Lu}/u.test(textOf(line.value)) && /\)[.,;]?$/.test(textOf(line.value)) && !/\d/.test(textOf(line.value.slice(0, cuts[at]))));
  return each ? lines.map((line, at) => ({ ...line, kind: 'entry', label: line.value.slice(0, cuts[at]), value: line.value.slice(cuts[at]) })) : null;
}

/** A heading with nothing under it but plain lines is their label ("Skill bases" over the skills); a name with nothing after it is a line of its own. */
function settled(drafts: readonly Draft[]): Draft[] {
  const out: Draft[] = [];
  for (let at = 0; at < drafts.length; at++) {
    const draft = drafts[at];
    const under = drafts.slice(at + 1);
    const end = under.findIndex((each) => each.kind !== 'text');
    const lines = end < 0 ? under : under.slice(0, end);
    const closed = end < 0 || under[end]?.kind === 'heading';
    const entries = bracketed(lines);
    if (draft?.kind === 'heading' && entries) {
      out.push(draft, ...entries);
      at += lines.length;
    } else if (draft?.kind === 'heading' && draft.table === undefined && lines[0] && closed && lines.reduce((sum, line) => sum + line.value.length, 0) <= LIST_WORDS) {
      out.push({ ...lines[0], kind: 'value', label: draft.value, value: lines.flatMap((line) => line.value), heading: null });
      at += lines.length;
    } else if (draft?.kind === 'entry' && draft.value.length === 0) out.push({ ...draft, kind: 'text', label: [], value: draft.label });
    else if (draft) out.push(draft);
  }
  return out;
}

/** A number in a list, or a mark, before the name is no part of it. */
function nameItem({ value: words, sure }: Draft): SchemaItem {
  const value = textOf(words).replace(/^(\d+\s*[.)]|[\u2022*])\s*(?=\p{L})/u, '').replace(/\s*[:;,]$/, '');
  return { ...itemOf({ kind: 'name', property: 'name', value, words, doubt: words.length === 0 ? 'no name' : null }), ...(sure ? { sure } : {}) };
}

/** More words than this under a heading are a section, not its value. */
const LIST_WORDS = 60;

/** Every statblock's drafts as items. */
export function kindItems(drafts: readonly (readonly Draft[])[]): SchemaItem[][] {
  const labels = kindLabels(drafts);
  const places = sharedPlaces(drafts.map((own) => itemsOf(own, labels, null)));
  return drafts.map((own) => itemsOf(own, labels, places));
}

/** Places among the stat lines where most statblocks have a name of their own with a value ("Thick coat -d2", "Leather -d2"): there the place is the property, and the name a part of what it says. */
function sharedPlaces(blocks: readonly (readonly SchemaItem[])[]): Set<string> {
  const named = new Map<string, string[]>();
  for (const item of blocks.flat()) if (item.kind === 'entry' && item.property.startsWith('text:')) named.set(item.property, [...(named.get(item.property) ?? []), item.label ?? '']);
  return new Set([...named].filter(([, labels]) => labels.length >= Math.max(2, 0.3 * blocks.length) && new Set(labels).size >= 2).map(([place]) => place));
}

/** `places` null: every name with a short value goes by its place, so the places can be compared. */
function itemsOf(given: readonly Draft[], { keyOf: key, shared }: KindLabels, places: ReadonlySet<string> | null): SchemaItem[] {
  let anchor = 'name';
  let nth = 0;
  const settle = (property: string): string => {
    anchor = property;
    nth = 0;
    return property;
  };
  const placed = (): string => `text:${anchor}:${nth++}`;
  return settled(given).map((draft) => {
    if (draft.kind === 'name') return nameItem(draft);
    const printed = draft.label.length > 0 ? clean(textOf(draft.label)).replace(/\s*[.:]$/, '') : null;
    const label = draft.typed ?? printed;
    const value = clean(textOf(draft.value));
    const facts = { sure: draft.sure, label, value, heading: draft.heading, words: [...draft.label, ...draft.value], table: draft.table };
    if (draft.kind === 'heading' && draft.table !== undefined) return itemOf({ ...facts, kind: 'heading', property: settle(`columns:${draft.table}`), heading: null });
    if (draft.kind === 'heading') return itemOf({ ...facts, kind: 'heading', property: settle(`heading:${keyOf(value)}`), label: null, heading: null });
    if (label === null) return itemOf({ ...facts, kind: 'text', property: placed() });
    if (draft.cells) {
      return itemOf({ ...facts, kind: 'entry', property: `entries:${draft.table ?? ''}`, parts: draft.cells.map((cell) => ({ label: textOf(cell.column), value: textOf(cell.words) })) });
    }
    if (draft.kind === 'value' || (draft.heading === null && shared.has(key(label)) && !closedByStop(draft.label))) {
      return itemOf({ ...facts, kind: 'value', property: settle(`label:${key(label)}`), doubt: value === '' ? 'no value' : draft.unsure ? 'the row has other values than labels' : null });
    }
    // A name of its own with a short value among the stat lines ("Thick coat -d2") is what stands in that place in every statblock.
    if (draft.heading === null && draft.value.length <= 4 && !/[.:]$/.test(textOf(draft.label))) {
      const place = placed();
      if (places === null || places.has(place)) return itemOf({ ...facts, kind: 'entry', property: place });
      return itemOf({ ...facts, kind: 'value', property: settle(`label:${key(label)}`) });
    }
    return itemOf({ ...facts, kind: 'entry', property: `entries:${keyOf(draft.heading ?? '')}` });
  });
}
