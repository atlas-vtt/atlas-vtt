import type { FieldValue } from '../atlasModel/statblocks/model/templateTypes';
import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import type { StatblockFields } from './scanJobTypes';

/**
 * Text of a book as Markdown that shows it, and nothing else. A PDF may hold anything, and a statblock's values are
 * Markdown once they are in its draft: Atlas's sheet and Obsidian draw them, and other plugins act on what they hold. So
 * every value a reader hands on, and every word taken off a page, comes into a draft through here; what the user types on
 * the sheet, or in the note, is their own Markdown and does not. Pure.
 *
 * Obsidian draws more than CommonMark does (`a_b c_d_e` in italics, `a * b * c` too, bare addresses as links), and the
 * rules here follow what it was seen to draw.
 */

const LINE_BREAK = /\r\n?|[\v\f\u0085\u2028\u2029]/g;
/** Control characters, and format characters that turn text around or stand in it unseen; the joiners some scripts and emoji are written with stay. */
const UNSEEN = /[^\P{Cc}\n\t]|[\u200b\u2060\ufeff\u202a-\u202e\u2066-\u2069]/gu;

/**
 * What means something wherever it stands. Marks that are common in print and mean something only beside another
 * ("50 %", "Table #1", "Bed & Board", "HP > 10") are left alone where they stand by themselves. `<%` is broken in the middle:
 * templates are run on a new note's plain text, where a backslash before it says nothing; `](` is, for what looks for links
 * the same way.
 */
const MARKUP = new RegExp([
  String.raw`[\\\x60*_[\]<$^]`,
  String.raw`(?<=^|\S)>|(?<=\])\(`,
  String.raw`~(?=~)|(?<=~)~|=(?==)|(?<==)=|%(?=%)|(?<=[%<])%`,
  String.raw`&(?=#|[a-z\d]{2})`,
  String.raw`#(?!\d+(?:[\s.,;:!?)]|$))`,
  String.raw`:(?=\/\/)|(?<=www)\.(?=[^\s.])`,
].join('|'), 'giu');

/** Drawn like nothing at all: it keeps two colons apart, which some plugins read as a field with Markdown of its own. */
const APART = '\u2060';
/** `@` before a word names a value of the statblock to Atlas, and an address to Obsidian. */
const AT = '&#64;';

const inLine = (line: string): string => line.replace(MARKUP, String.raw`\$&`).replace(/:(?=\\?:)/g, `:${APART}`).replace(/@(?=\w)/g, AT);

/** A line among others that would be read as a list, a heading's rule, a rule or a table's; Atlas's sheet sees to a line that stands alone. */
const asLine = (line: string): string => line
  .replace(/^[-+=](?=\s|$)/, String.raw`\$&`)
  .replace(/^(\d{1,9})([.)])(?=\s|$)/, String.raw`$1\$2`)
  .replace(/^([|:\s]*)-(?=[|:\s-]*$)/, String.raw`$1\-`);

/** What the reader of layouts Atlas Books knows opens each item of a printed list with, on a line of its own: a list is markup of ours. */
export const LIST_ITEM = '- ';

/** Printed text as Markdown that reads like it; `lists`: where a line after another opens with `LIST_ITEM`, it is an item of a list. */
export function asMarkdown(printed: string, lists = false): string {
  const lines = printed.replace(LINE_BREAK, '\n').replace(UNSEEN, '').split('\n').map((line) => line.replace(/^[ \t]+/, ''));
  if (lines.length === 1) return inLine(lines[0] ?? '');
  const text = (line: string): string => asLine(inLine(line));
  return lines.map((line, at) => (lists && at > 0 && line.startsWith(LIST_ITEM) ? `${LIST_ITEM}${text(line.slice(LIST_ITEM.length).trimStart())}` : text(line))).join('\n');
}

const ESCAPED = new RegExp(`\\\\([!-/:-@[-\`{-~])|:${APART}(?=\\\\?:)|${AT}`, 'g');

/** Markdown of `asMarkdown` as it was printed; the user's own Markdown keeps its marks. */
export const asPrinted = (markdown: string): string => markdown.replace(ESCAPED, (found, mark: string | undefined) => mark ?? (found === AT ? '@' : ':'));

/** A key as a template names it is no text of the book; the names of a list of numbers are. */
const IS_KEY = /^[\p{L}\p{N}_]+$/u;

function mapped(value: FieldValue, text: (text: string) => string): FieldValue {
  if (typeof value === 'string') return text(value);
  if (Array.isArray(value)) return value.map((item) => mapped(item, text));
  if (!isPlainRecord(value)) return value;
  return Object.fromEntries(Object.entries(value as Record<string, FieldValue>).map(([key, item]) => [IS_KEY.test(key) ? key : text(key), mapped(item, text)]));
}

/** A value as a reader or a page gives it, as a draft holds it. */
export const valueAsMarkdown = (value: FieldValue, lists = false): FieldValue => mapped(value, (text) => asMarkdown(text, lists));
/** A draft's value as it reads. */
export const valueAsPrinted = (value: FieldValue): FieldValue => mapped(value, asPrinted);

/** How a value that is said by how it reads was written, to write what is typed in its place alike; `null` for one with Markdown of the user's own. */
export function writerOf(value: FieldValue): ((printed: FieldValue) => FieldValue) | null {
  const written = JSON.stringify(value);
  const lists = [true, false].find((each) => JSON.stringify(valueAsMarkdown(valueAsPrinted(value), each)) === written);
  return lists === undefined ? null : (printed) => valueAsMarkdown(printed, lists);
}

const fieldsWith = (fields: StatblockFields, change: (value: FieldValue) => FieldValue): StatblockFields => Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, change(value)]));

/** Everything a reader read of a statblock, as its draft holds it. */
export const fieldsAsMarkdown = (fields: StatblockFields, lists: boolean): StatblockFields => fieldsWith(fields, (value) => valueAsMarkdown(value, lists));
export const fieldsAsPrinted = (fields: StatblockFields): StatblockFields => fieldsWith(fields, valueAsPrinted);
