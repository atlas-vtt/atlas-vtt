import { fieldByKey, labelFromKey } from '../../../atlasModel/statblocks/model/fieldKeys';
import { isReservedKey } from '../../../atlasModel/statblocks/model/reservedKeys';
import type { EntryShape, FieldType, FieldValue, TemplateField } from '../../../atlasModel/statblocks/model/templateTypes';
import { isEmptyValue } from '../../../atlasModel/statblocks/values/emptyValue';
import { isPlainRecord } from '../../../atlasModel/statblocks/values/fieldValueOf';
import { valueAsPrinted } from '../../../scanJob/bookText';
import type { StatblockFields } from '../../../scanJob/scanJobTypes';
import { isEntry } from '../../../scanJob/templateDraft';

/**
 * A statblock's values as the strip edits them: which fields it lists and in what order, which
 * editor a value takes, and the text of a value and the value of a text. Pure.
 */

export type EditorKind = 'text' | 'paragraphs' | 'number' | 'list' | 'scores' | 'entries' | 'pairs' | 'json';

/** A value the strip lists: under the key it is stored by, with the template's label and field. */
export interface ListedField {
  readonly key: string;
  readonly label: string;
  readonly field: TemplateField | null;
}

/** Text this long, or of several lines, is edited as paragraphs. */
const LONG_TEXT = 160;
const NUMBER = /^[-+−]?\d+(?:[.,]\d+)?$/;

/**
 * The template's fields in its order (the picture is chosen on the page, not typed), each under
 * the key the statblock holds its value by, then every other value the statblock holds.
 */
export function listedFields(fields: readonly TemplateField[], values: StatblockFields, read: StatblockFields): ListedField[] {
  const held = new Set([...Object.keys(values), ...Object.keys(read)]);
  const listed: ListedField[] = [];
  for (const field of fields) {
    if (field.type === 'image') continue;
    const key = [field.key, ...(field.formerKeys ?? [])].find((candidate) => held.has(candidate)) ?? field.key;
    listed.push({ key, label: field.label, field });
  }
  const shown = new Set(listed.map((entry) => entry.key));
  for (const key of held) {
    if (shown.has(key) || key === 'image' || isReservedKey(key) || fieldByKey(fields, key)) continue;
    listed.push({ key, label: labelFromKey(key), field: null });
  }
  return listed;
}

/** A record among field values; `isPlainRecord` itself narrows to a record of anything. */
export function isRecordValue(value: FieldValue | undefined): value is { [key: string]: FieldValue } {
  return isPlainRecord(value);
}

function isPairItem(value: unknown): boolean {
  return isPlainRecord(value) && Object.values(value).every((item) => typeof item === 'number' || typeof item === 'string');
}

function editorOfType(type: FieldType | null): EditorKind {
  switch (type) {
    case 'number': return 'number';
    case 'markdown': return 'paragraphs';
    case 'list': return 'list';
    case 'scores': return 'scores';
    case 'entries': return 'entries';
    case 'pairs': return 'pairs';
    default: return 'text';
  }
}

/** The editor a value takes: by its shape where it has one, else by its field's type. */
export function editorFor(type: FieldType | null, value: FieldValue | undefined): EditorKind {
  if (value === undefined || isEmptyValue(value)) return editorOfType(type);
  if (typeof value === 'number') return 'number';
  if (typeof value === 'string') return type === 'markdown' || value.length > LONG_TEXT || value.includes('\n') ? 'paragraphs' : 'text';
  if (Array.isArray(value)) {
    if (value.every((item) => item === null || typeof item === 'number')) return 'scores';
    if (value.every(isEntry)) return 'entries';
    if (value.every(isPairItem)) return 'pairs';
    if (value.every((item) => typeof item === 'string')) return 'list';
    return 'json';
  }
  return isPairItem(value) ? 'pairs' : 'json';
}

/** A draft's value as it reads. */
export const textOf = (value: FieldValue | undefined): string => asWritten(value === undefined ? undefined : valueAsPrinted(value));

/** The text of a value as it is held. */
export function asWritten(value: FieldValue | undefined): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value.join(', ');
  return JSON.stringify(value);
}

/** A number where the text is one, nothing where it is empty, else the text as typed. */
export function numberOrText(text: string): FieldValue {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  return NUMBER.test(trimmed) ? Number(trimmed.replace('−', '-').replace(',', '.')) : text;
}

export function plainText(text: string): FieldValue {
  return text;
}

/** "a, b, c" as a list of words. */
export function wordList(text: string): FieldValue {
  return text.split(',').map((word) => word.trim()).filter((word) => word.length > 0);
}

/** JSON where the text is JSON, else the text. */
export function jsonOrText(text: string): FieldValue {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed === undefined ? text : (parsed as FieldValue);
  } catch {
    return text;
  }
}

export interface PairRow {
  readonly key: string;
  readonly value: FieldValue;
}

/** `{ dex: 5 }` and `[{ dex: 5 }]` as rows of a key and its value. */
export function pairRows(value: FieldValue | undefined): PairRow[] {
  const records = Array.isArray(value) ? value.filter(isRecordValue) : isRecordValue(value) ? [value] : [];
  return records.flatMap((record) => Object.entries(record).map(([key, item]) => ({ key, value: item })));
}

/** Rows back in the shape the value had: a list of one-key records, or one record. */
export function pairsValue(rows: readonly PairRow[], like: FieldValue | undefined): FieldValue {
  if (Array.isArray(like) || like === undefined || like === null) return rows.map((row) => ({ [row.key]: row.value }));
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

/** The keys of an entry's name and text. */
export function entryKeys(shape: EntryShape | undefined): { readonly name: string; readonly text: string } {
  return { name: shape?.nameKey ?? 'name', text: shape?.textKey ?? 'desc' };
}
