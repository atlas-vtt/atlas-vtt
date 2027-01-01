import type { FieldValue, StatblockTemplate, TemplateBlock } from '../atlasModel/statblocks/model/templateTypes';
import { fieldsShownBy, flattenReadingOrder } from '../atlasModel/statblocks/model/treeQueries';
import type { SchemaBlock, SchemaItem } from './schemaTypes';

/**
 * The words a sheet shows, read from the template and the note alone, against the words the statblock owes: whatever
 * made the two, a word missing here is missing for whoever reads the sheet.
 */

type Fields = Readonly<Record<string, FieldValue>>;
type Words = Map<string, number>;

const wordsOf = (text: string): string[] => text.normalize('NFKC').toLowerCase().match(/\p{L}+|\p{N}+/gu) ?? [];

function counted(texts: readonly string[]): Words {
  const words: Words = new Map();
  for (const word of texts.flatMap(wordsOf)) words.set(word, (words.get(word) ?? 0) + 1);
  return words;
}

const isHeld = (value: FieldValue | undefined): boolean => value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0);

function textsIn(value: FieldValue | undefined, called: ReadonlyMap<string, string>): string[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value.flatMap((each) => textsIn(each, called));
  if (typeof value === 'object') return Object.entries(value).flatMap(([key, each]) => [called.get(key) ?? '', ...textsIn(each, called)]);
  return [String(value)];
}

/** Every text a block puts on the sheet of this note: its own words, then what its fields hold. */
function textsOf(block: TemplateBlock, template: StatblockTemplate, fields: Fields): string[] {
  if (block.showWhen && !isHeld(fields[block.showWhen.field])) return [];
  if (block.type === 'heading') return [block.text];
  const held = fieldsShownBy(block).filter((key) => isHeld(fields[key]));
  if (held.length === 0) return [];
  const said = 'heading' in block ? block.heading ?? '' : '';
  // A text or a list goes by its heading; every other value by its label, the block's own or the field's.
  const named = block.type !== 'text' && block.type !== 'entries';
  const label = 'label' in block ? block.label : undefined;
  return [said, ...held.flatMap((key) => {
    const field = template.fields.find((each) => each.key === key);
    const parts = new Map((field?.entry?.extras ?? []).map((extra) => [extra.key, extra.label]));
    // A pair is named by its own key; the names of an entry's parts are the template's.
    const pairs = field?.type === 'pairs' ? new Map(textKeys(fields[key]).map((name) => [name, name])) : parts;
    return [named ? label ?? field?.label ?? '' : '', ...(field?.slots ?? []), ...textsIn(fields[key], pairs)];
  })];
}

/** Every text the sheet of this note shows, block after block. */
export const sheetTexts = (template: StatblockTemplate, fields: Fields): string[] => flattenReadingOrder(template.layout.blocks).flatMap((each) => textsOf(each, template, fields));

const textKeys = (value: FieldValue | undefined): string[] => (Array.isArray(value) ? value : [value]).flatMap((each) => (each !== null && typeof each === 'object' ? Object.keys(each) : []));

/** What a piece of a statblock says; a label goes by the spelling most statblocks have. */
function saidBy(item: SchemaItem, labels: ReadonlyMap<string, string>): string {
  return `${item.kind === 'value' ? labels.get(item.property) ?? item.label ?? '' : item.label ?? ''} ${item.value}`;
}

/** The pieces of the statblock that say a word its sheet shows too seldom, a table's row of names before anything else. */
export function unshown(block: SchemaBlock, template: StatblockTemplate, fields: Fields, labels: ReadonlyMap<string, string>): Set<SchemaItem> {
  const shown = counted(sheetTexts(template, fields));
  const owed = counted(block.items.map((item) => saidBy(item, labels)));
  const lost = new Set([...owed].filter(([word, count]) => count > (shown.get(word) ?? 0)).map(([word]) => word));
  if (lost.size === 0) return new Set();
  const saying = block.items.filter((item) => item.kind !== 'text' && item.kind !== 'name' && wordsOf(saidBy(item, labels)).some((word) => lost.has(word)));
  const heads = saying.filter((item) => item.kind === 'heading' && item.table !== undefined);
  return new Set(heads.length > 0 ? heads : saying);
}

/** The statblock with these pieces as plain lines, which every sheet shows where they stand. */
export function asLines(block: SchemaBlock, plain: ReadonlySet<SchemaItem>): SchemaBlock {
  if (plain.size === 0) return block;
  return { items: block.items.map((item) => (plain.has(item) ? { ...item, kind: 'text', property: `text:heading:${item.property}`, label: null, value: `${item.label ?? ''} ${item.value}`.trim(), parts: [], table: undefined } : item)) };
}
