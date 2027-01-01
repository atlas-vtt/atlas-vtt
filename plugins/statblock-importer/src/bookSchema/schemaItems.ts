import { asMarkdown } from '../scanJob/bookText';
import { DRAWN, holdsSign } from './corrections/drawnSigns';
import { cellsOf, keyOf, printedText, textOf } from './printedLines';
import type { Word } from './frameWords';
import { labelKeys } from './labelKeys';
import { placesOf } from './printedPlaces';
import type { Draft } from './drafts';
import type { SchemaItem } from './schemaTypes';
import { isSign, numbersIn } from './printedNumber';
import { isTokenLine } from './tokenValues';

/** The drafts of a kind's statblocks as items, each under its property: a label's own name, an entry's heading, a line's place after the last label or heading. */

export function clean(text: string): string {
  // "Stun gun \u2013 kept in the cabin": a dash between a label and its words is no part of them.
  return text.replace(/^[\s:.;,|\u2022\u25c6]+(?!\d)|[\s;,|\u2022\u25c6]+$/gu, '').replace(/^[\u2013\u2014-]\s+(?=\p{L}{2})/u, '').trim();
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

/** A number read from the page's picture that is not certain stays doubtful whatever the user said the words are. */
const isDoubtedNumber = (word: Word): boolean => word.unsure === true && (/\d/.test(word.text) || isSign(word.text));

export function itemOf({ kind, property, label = null, value, heading = null, doubt = null, table, parts = [], words, sure }: ItemFacts): SchemaItem {
  return { kind, property, label, value, parts, heading, ...(table === undefined ? {} : { table }), doubt: words.some(isDoubtedNumber) ? 'a number may be misread' : sure ? null : doubt, ...(words.some((word) => word.unsure) ? { unsureLetters: true } : {}), places: placesOf(words), // A dash alone in a cell is no sign of the next cell's number.
    numbers: cellsOf(words).flatMap((cell) => numbersIn(textOf(cell))), ...(sure ? { sure } : {}) };
}

/** What a line the user wants as printed goes by: it is a line of its own place, never a field its siblings share. */
const AS_PRINTED = 'text:heading:as printed';

/** A line or a table as printed. Nothing about it is doubted but a sign in it no font names. */
function printedItem({ value: words, heading, grid }: Draft): SchemaItem {
  const signs = grid ? words.some((word) => word.symbol) : holdsSign(words);
  const text = grid ? grid.rows.map((row) => printedText(row.flat())).join('\n') : clean(printedText(words));
  const item = itemOf({ kind: 'text', property: AS_PRINTED, value: text, heading, words });
  return { ...item, sure: true, doubt: signs ? DRAWN : null, ...(grid ? { grid: gridOf(grid) } : {}) };
}

/** The names over a table are plain text to Atlas: a line of them that would need Markdown to read right is its first row. */
function gridOf({ named, rows }: NonNullable<Draft['grid']>): NonNullable<SchemaItem['grid']> {
  const cells = rows.map((row) => row.map((cell) => (cell.length === 0 ? null : textOf(cell))));
  const [first = [], ...rest] = cells;
  const names = first.map((name) => name ?? '');
  return named && names.every((name) => asMarkdown(name) === name) ? { columns: names, rows: rest } : { columns: null, rows: cells };
}

/** The words of a label and its value, the line the value stands on first: beside a number is shown the print it was read from, not the name over it. */
function wordsAsShown({ kind, label, value }: Draft): Word[] {
  const [name, first] = [label.at(-1), value[0]];
  const isBeside = !name || !first || (name.page === first.page && Math.min(name.y1, first.y1) - Math.max(name.y0, first.y0) > 0.4 * (first.y1 - first.y0));
  return kind !== 'value' || isBeside ? [...label, ...value] : [...value, ...label];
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

type Drafts = readonly Draft[];

/** A name with nothing behind it that the other statblocks print as a heading is a heading here as well. */
function headingReader(drafts: readonly Drafts[]): (own: Drafts) => Draft[] {
  const said = (draft: Draft): string => keyOf(textOf([...draft.label, ...draft.value]));
  const headings = new Set(drafts.flat().filter((draft) => draft.kind === 'heading' && draft.table === undefined).map(said));
  const bare = (draft: Draft): boolean => (draft.kind === 'text' ? draft.value.length <= 5 : draft.kind !== 'name' && draft.kind !== 'heading' && draft.value.length === 0) && draft.sure !== true && draft.cells === undefined;
  return (own) => {
    let heading: string | null = null;
    return own.map((draft) => {
      const words = [...draft.label, ...draft.value];
      const found = bare(draft) && words.length > 0 && headings.has(said(draft));
      if (draft.kind === 'heading' || !found) {
        if (draft.kind === 'heading') heading = null;
        return heading !== null && draft.heading !== null ? { ...draft, heading } : draft;
      }
      heading = textOf(words);
      return { kind: 'heading', label: [], value: words, heading: draft.heading };
    });
  };
}

const UNSURE = 'its columns are not clear';

/** How a statblock's drafts are items of the kind `given` are of. */
export function itemReader(given: readonly Drafts[]): (own: Drafts) => SchemaItem[] {
  const headed = headingReader(given);
  const drafts = given.map(headed);
  const labels = kindLabels(drafts);
  const places = sharedPlaces(drafts.map((own) => itemsOf(own, labels, null)));
  return (own) => itemsOf(headed(own), labels, places);
}

/** Every statblock's drafts as items. */
export const kindItems = (given: readonly Drafts[]): SchemaItem[][] => given.map(itemReader(given));

/** Places among the stat lines where most statblocks have a name of their own with a value ("Thick coat -d2", "Leather -d2"): there the place is the property, and the name a part of what it says. */
function sharedPlaces(blocks: readonly (readonly SchemaItem[])[]): Set<string> {
  const named = new Map<string, string[]>();
  for (const item of blocks.flat()) if (item.kind === 'entry' && item.property.startsWith('text:')) named.set(item.property, [...(named.get(item.property) ?? []), item.label ?? '']);
  return new Set([...named].filter(([, labels]) => labels.length >= Math.max(2, 0.3 * blocks.length) && new Set(labels).size >= 2).map(([place]) => place));
}

/** A number in a list, or a mark, before the name is no part of it, nor the colon behind it. */
function nameItem({ value: words, sure }: Draft): SchemaItem {
  const value = textOf(words).replace(/^(\d+\s*[.)]|[\u2022*])\s*(?=\p{L})/u, '').replace(/\s*[:;,]$/, '');
  return itemOf({ kind: 'name', property: 'name', value, words, doubt: words.length === 0 ? 'no name' : null, sure });
}

/** Plain words follow: a value that ends in a comma before them was cut in two. */
const goesOnIn = (next: Draft | undefined): boolean => next?.kind === 'text';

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
  return given.map((read, index): SchemaItem => {
    if (read.printed !== undefined) return printedItem(read);
    // A name with nothing after it is a line of its own.
    // Nor is a number a name for anything: such a pair is a line of numbers.
    const nameless = (read.kind === 'entry' || read.kind === 'value') && read.typed === undefined && read.label.length > 0 && !/[\p{L}%#]/u.test(textOf(read.label));
    const draft: Draft = nameless || (read.kind === 'entry' && read.value.length === 0) ? { kind: 'text', label: [], value: [...read.label, ...read.value], heading: read.heading, ...(read.sure ? { sure: true } : {}) } : read;
    if (draft.kind === 'name') return nameItem(draft);
    const printed = draft.label.length > 0 ? clean(textOf(draft.label)).replace(/\s*[.:]$/, '') : null;
    const label = draft.typed ?? printed;
    const value = clean(textOf(draft.value));
    const facts = { sure: draft.sure, doubt: draft.unsure ? UNSURE : null, label, value, heading: draft.heading, words: wordsAsShown(draft), table: draft.table };
    if (draft.kind === 'heading' && draft.table !== undefined) return itemOf({ ...facts, kind: 'heading', property: settle(`columns:${draft.table}`), heading: null });
    if (draft.kind === 'heading') return itemOf({ ...facts, kind: 'heading', property: settle(`heading:${keyOf(value)}`), label: null, heading: null });
    if (label === null) return itemOf({ ...facts, kind: 'text', property: placed() });
    if (draft.cells) {
      return itemOf({ ...facts, kind: 'entry', property: `entries:${draft.table ?? ''}`, parts: draft.cells.map((cell) => ({ label: textOf(cell.column), value: textOf(cell.words) })) });
    }
    if (draft.kind === 'value' || isTokenLine(label, value) || (draft.heading === null && shared.has(key(label)) && !closedByStop(draft.label))) {
      return itemOf({ ...facts, kind: 'value', property: settle(`label:${key(label)}`), doubt: value === '' ? 'no value' : goesOnIn(given[index + 1]) && /[,(+&]$/.test(textOf(draft.value)) ? 'breaks off' : draft.unsure ? UNSURE : null });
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
