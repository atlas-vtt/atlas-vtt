import type { FieldValue, StatblockTemplate } from '../../../src/atlasModel/statblocks/model/templateTypes';
import { flattenReadingOrder } from '../../../src/atlasModel/statblocks/model/treeQueries';
import { plain } from './measure';

/**
 * A statblock as its note holds it: the template's fields in their order, each value as it is written.
 * What a value can be cut into is fixed here, never declared by the engine, so an engine gains nothing
 * by naming pieces no reader of the note would see.
 */

export interface WrittenCell {
  readonly key: string;
  /** The field's label on the sheet; empty for a line that has none. */
  readonly label: string;
  /** The name of an entry, a pair or a score inside its field. */
  readonly own: string | null;
  readonly value: string;
  readonly doubted: boolean;
  /** It is a further column of a table, so its name is the row's and is not said again. */
  readonly column: boolean;
  /** One of a list of names and numbers, which the sheet sets with commas. */
  readonly paired: boolean;
}

export interface WrittenStatblock {
  readonly template: StatblockTemplate;
  readonly fields: Readonly<Record<string, FieldValue>>;
  /** `key`, or `key.index` for one entry of a list. */
  readonly doubts: readonly string[];
}

const isRecord = (value: unknown): value is Record<string, FieldValue> => typeof value === 'object' && value !== null && !Array.isArray(value);
const said = (value: FieldValue | undefined): string => (typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '');

/** The fields whose numbers the sheet shows with their sign, as a table's scores or as its column. */
function signedFields(template: StatblockTemplate): Set<string> {
  return new Set(flattenReadingOrder(template.layout.blocks).flatMap((block) => (block.type === 'pairs' && block.display === 'signed' ? [block.field] : block.type === 'scores' ? [...(block.display === 'signed' ? [block.field] : []), ...(block.columns ?? []).flatMap((column) => (column.field && column.display === 'signed' ? [column.field] : []))] : [])));
}

/** What the sheet prints around the values the note holds: the headings, and the names of an entry list's columns. */
export function sheetWords({ template, fields }: WrittenStatblock): string[] {
  const headings = flattenReadingOrder(template.layout.blocks).flatMap((block) => (block.type === 'heading' ? [block.text] : []));
  return [...headings, ...template.fields.flatMap((field) => (fields[field.key] === undefined ? [] : (field.entry?.extras ?? []).map((extra) => extra.label)))];
}

/** Every value of the note, in the order the sheet shows them. */
export function cellsOf({ template, fields, doubts }: WrittenStatblock): WrittenCell[] {
  const signed = signedFields(template);
  const columns = new Set(flattenReadingOrder(template.layout.blocks).flatMap((block) => (block.type === 'scores' ? (block.columns ?? []).flatMap((column) => column.field ?? []) : [])));
  return template.fields.flatMap(({ key, label, slots, entry, type }): WrittenCell[] => {
    const value = fields[key];
    if (value === undefined || value === null) return [];
    const doubted = (index: number, own: string | null): boolean => doubts.includes(key) || doubts.includes(`${key}.${index}`) || doubts.includes(`${key}.${own}`);
    const shown = (text: string): string => (signed.has(key) && /^\d/.test(text) ? `+${text}` : text);
    const cell = (own: string | null, text: string, index: number): WrittenCell => ({ key, label: key === 'name' ? '' : label, own, value: shown(text), doubted: doubted(index, own), column: columns.has(key), paired: type === 'pairs' });
    if (!Array.isArray(value) && !isRecord(value)) return said(value).split('\n').map((line) => cell(null, line, 0));
    const items = Array.isArray(value) ? value : [value];
    return items.flatMap((item, index): WrittenCell[] => {
      if (isRecord(item) && ('name' in item || 'desc' in item || 'text' in item)) return [cell(said(item.name), [...(entry?.extras ?? []).map((extra) => said(item[extra.key])), said(item.desc ?? item.text)].filter(Boolean).join(' '), index)];
      if (isRecord(item)) return Object.entries(item).map(([own, each]) => cell(own, said(each), index));
      return item === null ? [] : [cell(slots?.[index] ?? null, said(item), index)];
    });
  });
}

/** Cut at commas, semicolons and bullets outside brackets. */
function listed(value: string, marks: RegExp): string[] {
  const out = [''];
  let depth = 0;
  for (const char of value) {
    if (/[([]/.test(char)) depth++;
    if (/[)\]]/.test(char)) depth = Math.max(0, depth - 1);
    if (depth === 0 && marks.test(char)) out.push('');
    else out[out.length - 1] += char;
  }
  return out.map((each) => each.trim()).filter(Boolean);
}

const NUMBER = /^[+-]?(\d[\d,./]*|\d*d\d+([+-]\d+)?)(st|nd|rd|th)?$/i;
const SHORT = 120;

/** What a reader sees at a glance in a value: the number it opens with, the note in its bracket, the parts its commas and semicolons set apart. */
export function piecesOf(value: string): string[] {
  const text = plain(value);
  const pieces = new Set<string>([...listed(text, /[,;\u2022|]/), ...listed(text, /[;\u2022|]/)]);
  if (text.length <= SHORT) {
    const [head = '', ...rest] = text.split(/\s+/);
    if (NUMBER.test(head.replace(/[,;:]$/, ''))) {
      pieces.add(head.replace(/[,;:]$/, ''));
      pieces.add(rest.filter((word) => !word.startsWith('(')).join(' '));
      if (rest.every((word) => NUMBER.test(word))) for (const word of rest) pieces.add(word);
    }
    for (const match of text.matchAll(/[([]([^()[\]]+)[)\]]/g)) {
      pieces.add(match[1] ?? '');
      pieces.add(text.replace(match[0], ' ').replace(/\s+/g, ' ').trim());
    }
  }
  pieces.delete(text);
  pieces.delete('');
  return [...pieces];
}

/** "Stealth +4": a name and its number in a list. */
export function pairsIn(value: string): { own: string; value: string }[] {
  return listed(plain(value), /[,;\u2022|]/).flatMap((item) => {
    const match = /^(.*?\p{L}.*?)[\s:]*([+-]?\s?\d+)\s*%?\s*(\([^()]*\))?$/u.exec(item);
    return match?.[1] && match[2] ? [{ own: match[1], value: match[2].replace(/\s/g, '') }] : [];
  });
}
