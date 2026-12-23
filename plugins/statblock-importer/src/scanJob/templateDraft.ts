import { labelFromKey } from '../atlasModel/statblocks/model/fieldKeys';
import { blockIdSource, newTemplateId, type BlockIdSource, type RandomSource } from '../atlasModel/statblocks/model/templateIds';
import {
  TEMPLATE_FORMAT, TEMPLATE_VERSION, type FieldType, type FieldValue, type StatblockTemplate, type TemplateBlock, type TemplateField,
} from '../atlasModel/statblocks/model/templateTypes';
import { boundField, collectBlockIds, fieldsShownBy, flattenReadingOrder } from '../atlasModel/statblocks/model/treeQueries';
import { isEmptyValue } from '../atlasModel/statblocks/values/emptyValue';
import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { headerRow, nameField, portraitField } from '../atlasModel/statblocks/presets/presetParts';
import { conventionalScoresBlock, conventionalSlots } from './builtInScores';
import type { StatblockFields } from './scanJobTypes';
import type { FitTemplate } from './templateFit';

/**
 * Templates made for a book's statblocks: a field for a key typed from the values the statblocks
 * hold under it, a block that shows it, a copy of a template with such fields added where the book
 * has them, and a new template of them all. Pure; ids come from the random source handed in.
 */

/** Text longer than this, or of several lines, is paragraphs rather than a line. */
const LONG_TEXT = 160;

function isNumberMap(value: unknown): boolean {
  return isPlainRecord(value) && Object.keys(value).length > 0 && Object.values(value).every((item) => typeof item === 'number');
}

/** A named entry of a statblock's list (an action, a trait): a record with a name or a text. */
export function isEntry(value: unknown): value is Record<string, unknown> {
  return isPlainRecord(value) && (typeof value.name === 'string' || typeof value.desc === 'string');
}

/** The field type one value asks for. */
function typeOfValue(value: FieldValue): FieldType {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'string') return value.length > LONG_TEXT || value.includes('\n') ? 'markdown' : 'text';
  if (isNumberMap(value)) return 'pairs';
  if (!Array.isArray(value)) return 'text';
  const items = value.filter((item) => item !== null);
  if (items.length === 0) return 'text';
  if (items.every((item) => typeof item === 'number')) return 'scores';
  if (items.every(isNumberMap)) return 'pairs';
  if (items.every(isEntry)) return 'entries';
  if (items.every((item) => typeof item === 'string')) return 'list';
  return 'text';
}

/**
 * The type of a field from the values statblocks hold under its key: what most of them are. Text
 * that is long in any statblock is paragraphs, and a tie reads as text, which shows any value.
 */
export function fieldTypeOf(values: readonly FieldValue[]): FieldType {
  const tally = new Map<FieldType, number>();
  for (const value of values) {
    if (isEmptyValue(value)) continue;
    const type = typeOfValue(value);
    tally.set(type, (tally.get(type) ?? 0) + 1);
  }
  const lines = (tally.get('text') ?? 0) + (tally.get('markdown') ?? 0);
  if (tally.has('markdown')) {
    tally.delete('text');
    tally.set('markdown', lines);
  }
  const ranked = [...tally].sort((a, b) => b[1] - a[1]);
  const [first, second] = ranked;
  if (!first) return 'text';
  return second && second[1] === first[1] ? 'text' : first[0];
}

/** Every non-empty value the statblocks hold under `key`. */
export function valuesOf(statblocks: readonly { readonly fields: StatblockFields }[], key: string): FieldValue[] {
  const values: FieldValue[] = [];
  for (const statblock of statblocks) {
    const value = statblock.fields[key];
    if (value !== undefined && !isEmptyValue(value)) values.push(value);
  }
  return values;
}

/** A field for `key`, typed from `values` and labelled from the key; scores take the slots Atlas's own templates give that key. */
export function fieldFor(key: string, values: readonly FieldValue[]): TemplateField {
  const field: TemplateField = { key, label: labelFromKey(key), type: fieldTypeOf(values) };
  if (field.type !== 'scores') return field;
  const slots = Math.max(1, ...values.map((value) => (Array.isArray(value) ? value.length : 0)));
  return { ...field, ...(conventionalSlots(key, slots) ?? { slots: Array.from({ length: slots }, (_, index) => String(index + 1)) }) };
}

/**
 * The table of a field of scores: drawn as Atlas's own templates draw scores of that key (with their
 * modifiers and saves), else one plain row. A column reads a field of its own only where the
 * template has that field; its formula stands otherwise.
 */
function scoresBlock(field: TemplateField, id: string, keys: ReadonlySet<string>): TemplateBlock {
  const drawn = conventionalScoresBlock(field.key, field.slots?.length ?? 0);
  if (!drawn) return { id, type: 'scores', field: field.key, orientation: 'row' };
  const { columns: given, ...shape } = drawn;
  const columns = (given ?? []).flatMap(({ field: from, ...column }) => {
    if (from !== undefined && keys.has(from)) return [{ ...column, field: from }];
    return column.formula === undefined ? [] : [column];
  });
  return { ...shape, id, ...(columns.length > 0 ? { columns } : {}) };
}

/** The block that shows a field on the card, by the field's type; `keys` are the fields of its template. */
export function blockFor(field: TemplateField, id: string, keys: ReadonlySet<string> = new Set([field.key])): TemplateBlock {
  switch (field.type) {
    case 'entries': return { id, type: 'entries', field: field.key, heading: field.label };
    case 'scores': return scoresBlock(field, id, keys);
    case 'pairs': return { id, type: 'pairs', field: field.key, label: field.label, display: 'signed' };
    case 'list': return { id, type: 'tags', field: field.key, label: field.label, look: 'comma' };
    case 'markdown': return { id, type: 'text', field: field.key, heading: field.label };
    default: return { id, type: 'stat', field: field.key, look: 'run-in' };
  }
}

/** A block per field; a field that a table of scores shows as a column gets none of its own. */
function blocksFor(fields: readonly TemplateField[], nextId: BlockIdSource, known: readonly string[] = []): TemplateBlock[] {
  const keys = new Set([...known, ...fields.map((field) => field.key)]);
  const blocks = fields.map((field) => blockFor(field, nextId(), keys));
  const inColumns = new Set(blocks.flatMap((block) => (block.type === 'scores' ? (block.columns ?? []).flatMap((column) => column.field ?? []) : [])));
  return blocks.filter((block) => !(block.type === 'pairs' && inColumns.has(block.field)));
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * The card's blocks with `added` among them, each after the block that shows the key its own key
 * follows in the statblocks (`order`), so a value stands where the book prints it; one whose
 * neighbours the card does not show, and every one without an order, goes to the end.
 */
function placedBlocks(base: FitTemplate, given: readonly unknown[], added: readonly TemplateBlock[], order: readonly string[]): unknown[] {
  const shown = new Map(base.template.layout.blocks.map((block) => [block.id, new Set(flattenReadingOrder([block]).flatMap((part) => fieldsShownBy(part)))]));
  const placed = given.map((block) => ({ block, keys: (isPlainRecord(block) && typeof block.id === 'string' ? shown.get(block.id) : undefined) ?? new Set<string>() }));
  for (const block of added) {
    const key = boundField(block) ?? '';
    const before = order.slice(0, Math.max(0, order.indexOf(key))).reverse();
    const neighbour = before.find((earlier) => placed.some((entry) => entry.keys.has(earlier)));
    const at = neighbour === undefined ? -1 : placed.findLastIndex((entry) => entry.keys.has(neighbour));
    placed.splice(at < 0 ? placed.length : at + 1, 0, { block, keys: new Set([key]) });
  }
  return placed.map((entry) => entry.block);
}

/**
 * A copy of `base` with `added` fields and a block for each, under a new id: at the end of its
 * card, or with `order` (the statblocks' keys as they hold them) where the book has the value. It
 * is made from the template as its file holds it, so whatever the file carries stays.
 */
export function extendedTemplate(base: FitTemplate, name: string, added: readonly TemplateField[], random: RandomSource = Math.random, order: readonly string[] = []): Record<string, unknown> {
  // A built-in is frozen, and a file's JSON is plain data: a JSON round trip copies both.
  const copy: unknown = JSON.parse(JSON.stringify(base.raw));
  const template: Record<string, unknown> = isPlainRecord(copy) ? copy : {};
  const layout: Record<string, unknown> = isPlainRecord(template.layout) ? template.layout : { maxColumns: 2 };
  const nextId = blockIdSource(collectBlockIds(base.template.layout.blocks), random);
  const blocks = blocksFor(added, nextId, base.template.fields.map((field) => field.key));
  return {
    ...template,
    format: TEMPLATE_FORMAT,
    version: typeof template.version === 'number' ? template.version : TEMPLATE_VERSION,
    id: newTemplateId(name, random),
    derivedFrom: { templateId: base.id, ...(base.revision === undefined ? {} : { revision: base.revision }) },
    fields: [...listOf(template.fields), ...added],
    layout: { ...layout, blocks: placedBlocks(base, listOf(layout.blocks), blocks, order) },
  };
}

/** A new template where no template is like the statblocks: the name and portrait every template has, then a field and a block per key, in order. */
export function freshTemplate(name: string, fields: readonly TemplateField[], random: RandomSource = Math.random): StatblockTemplate {
  const nextId = blockIdSource([], random);
  const own = fields.filter((field) => field.key !== 'name' && field.key !== 'image');
  return {
    format: TEMPLATE_FORMAT,
    version: TEMPLATE_VERSION,
    id: newTemplateId(name, random),
    fields: [nameField(), portraitField(), ...own],
    layout: {
      maxColumns: 2,
      blocks: [
        headerRow({ row: nextId(), section: nextId(), image: nextId() }, [{ id: nextId(), type: 'title', field: 'name', level: 1 }]),
        { id: nextId(), type: 'divider' },
        ...blocksFor(own, nextId),
      ],
    },
  };
}

/** A template as its file's text. */
export function templateFileText(template: unknown): string {
  return `${JSON.stringify(template, null, 2)}\n`;
}
