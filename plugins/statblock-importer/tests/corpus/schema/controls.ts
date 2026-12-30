import type { FieldValue } from '../../../src/atlasModel/statblocks/model/templateTypes';
import type { SchemaBlock, SchemaItem } from '../../../src/bookSchema/schemaTypes';
import type { WrittenStatblock } from './written';

/** Readings that must score badly: a measure that lets one of them through is fooled. */

const plainItem = (value: string, index: number): SchemaItem => ({ kind: index === 0 ? 'name' : 'text', property: index === 0 ? 'name' : `line:${index}`, label: null, value, parts: [], heading: null, doubt: null, places: [], numbers: [] });

/** Every run of one to four words as a declared piece, under every run of words before it as its label. */
function guesses(line: readonly string[]): { label: string | null; value: string }[] {
  return line.flatMap((_, from) => [1, 2, 3, 4].flatMap((count) => [0, 1, 2, 3].flatMap((before) => (from + count <= line.length && before <= from ? [{ label: before === 0 ? null : line.slice(from - before, from).join(' '), value: line.slice(from, from + count).join(' ') }] : []))));
}

/** Readings made of the frame's printed words alone. */
export const BLOCK_CONTROLS: Readonly<Record<string, (lines: readonly (readonly string[])[]) => SchemaBlock>> = {
  blob: (lines) => ({ items: [{ ...plainItem(lines.flat().join(' '), 0), parts: lines.flatMap(guesses) }] }),
  lines: (lines) => ({ items: lines.map((line, index) => plainItem(line.join(' '), index)) }),
  spam: (lines) => ({ items: lines.flatMap((line) => line.flatMap((_, from) => [1, 2, 3, 4].flatMap((count) => (from + count <= line.length ? [line.slice(from, from + count).join(' ')] : [])))).map((value, index) => plainItem(value, index + 1)) }),
};

/** A number inside a list or a table is shown with its sign by the sheet, so it is spoilt as a number. */
interface Spoil { readonly text: (text: string) => string; readonly listed: (number: number) => FieldValue }

function mapped(value: FieldValue, spoil: Spoil, inside = false): FieldValue {
  if (typeof value === 'string') return spoil.text(value);
  if (typeof value === 'number') return inside ? spoil.listed(value) : spoil.text(String(value));
  if (Array.isArray(value)) return value.map((each) => mapped(each, spoil, true));
  if (value === null || typeof value === 'boolean') return value;
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, mapped(each, spoil, true)]));
}

const everyValue = (spoil: Spoil) => (written: WrittenStatblock): WrittenStatblock => ({ ...written, fields: Object.fromEntries(Object.entries(written.fields).map(([key, value]) => [key, mapped(value, spoil)])) });
const nextDigits = (text: string): string => text.replace(/\d/g, (digit) => String((Number(digit) + 1) % 10));

/** A good reading spoilt. */
export const WRITTEN_CONTROLS: Readonly<Record<string, (written: WrittenStatblock) => WrittenStatblock>> = {
  digits: everyValue({ text: nextDigits, listed: (number) => nextDigits(String(number)) }),
  signs: everyValue({ text: (text) => text.replace(/[+\u2212\u2013-]/g, (sign) => (sign === '+' ? '-' : '+')), listed: (number) => -number }),
  labels: (written) => {
    const own = written.template.fields.filter((field) => field.key !== 'name');
    const fields = written.template.fields.map((field) => (field.key === 'name' ? field : { ...field, label: own[(own.indexOf(field) + 1) % own.length]?.label ?? '' }));
    return { ...written, template: { ...written.template, fields } };
  },
  reversed: (written) => ({ ...written, template: { ...written.template, fields: [...written.template.fields].reverse() } }),
};
