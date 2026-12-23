import { escapePatternText } from '../../../atlasModel/statblocks/expressions/patternParse';
import type { FieldKey, FieldType, FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import { norm } from '../../../detect/textNorm';
import { compileReader } from '../../align/patternReader';
import type { TemplateParts } from '../../align/variantContext';
import { patternFromExample } from '../../template/examplePatterns';
import { textOf } from '../exampleValues';
import { cutText, type ValueCut } from '../../fill/valueCut';

/**
 * A pattern that reads a value out of the piece of text it stands in, for a fix that showed only part
 * of a label's value or a slot line: one that captures the other values read from that piece beside
 * it where it can (`patternFromExample`), else the printed text before and after it kept as it is.
 * A book sets the text around a value alike in every statblock of a kind, so a pattern is kept only
 * where it reads the same piece of most other statblocks of the kind (`siblings`): text that is this
 * statblock's own ("22 (5d8)") reads no other. Pure.
 */

/** Where a value stands in a piece's text as a fix's rule cuts it: in UTF-16 units of the text tidied (`norm`). */
export type CutAt = number;

/** The place in the tidied `text` (`CutAt`) of the place `at` (UTF-16 units) in `text` as printed. */
export function cutAt(text: string, at: number): CutAt {
  return norm(`${text.slice(0, at)}x`).length - 1;
}

/** Where `part` stands in `text`, where it stands there once; -1 where it stands nowhere or more than once. */
function onlyAt(text: string, part: string): number {
  const first = text.indexOf(part);
  return first >= 0 && text.indexOf(part, first + 1) < 0 ? first : -1;
}

/** Where `part` stands in `text`: at `at` where that is known, else where it stands once; -1 where it cannot be told. */
function placed(text: string, part: string, at: CutAt | null): number {
  if (part === '') return -1;
  return at === null ? onlyAt(text, part) : text.startsWith(part, at) ? at : -1;
}

/** The text a value is printed as: numbers as written, signed values with their sign. */
function forms(value: FieldValue): string[] {
  if (typeof value === 'number') return [String(value), `+${value}`, String(value).replace('-', '−')];
  return typeof value === 'string' ? [norm(value)] : [];
}

function aroundValue(printed: string, key: FieldKey, value: FieldValue, place: CutAt | null): string | null {
  const text = norm(printed);
  for (const form of forms(value)) {
    const at = placed(text, form, place);
    if (at >= 0) return `${escapePatternText(text.slice(0, at))}{${key}}${escapePatternText(text.slice(at + form.length))}`;
  }
  return null;
}

function reads(pattern: string, text: string, key: FieldKey, value: FieldValue, parts: TemplateParts): boolean {
  const read = compileReader(pattern, parts.model.fields, parts.model.template.lookups)?.read(norm(text));
  return read !== null && read !== undefined && norm(textOf(read.values[key])) === norm(textOf(value));
}

function readsMost(pattern: string, siblings: readonly string[], parts: TemplateParts): boolean {
  if (siblings.length === 0) return true;
  const reader = compileReader(pattern, parts.model.fields, parts.model.template.lookups);
  return siblings.filter((text) => reader?.read(norm(text))).length * 2 >= siblings.length;
}

/**
 * `beside`: values read from the same piece of this record by other fields; `siblings`: the same piece's text in the kind's
 * other records; `at`: where the value shown stands in `printed`, `null` where that is not known. A pattern made from the
 * values says nothing of which of two alike it captures, so it is made only where the value stands once.
 */
export function fixPattern(printed: string, key: FieldKey, value: FieldValue, beside: Readonly<Record<FieldKey, FieldValue>>, siblings: readonly string[], parts: TemplateParts, at: CutAt | null): string | null {
  const shown = typeof value === 'object' ? null : value;
  if (shown === null) return null;
  const text = norm(printed);
  const once = forms(shown).filter((form) => form !== '' && text.includes(form)).every((form) => onlyAt(text, form) >= 0);
  const candidates = [once ? patternFromExample(printed, { ...beside, [key]: shown }, parts.model.fields) : null, aroundValue(printed, key, shown, at)];
  return candidates.find((pattern): pattern is string => pattern !== null && reads(pattern, printed, key, shown, parts) && readsMost(pattern, siblings, parts)) ?? null;
}

const DIGIT = /\d/;
const WORD = /[\p{L}\p{N}]/u;

/** Text before a value it may be found after, most telling first: the words and marks since the last number, the marks alone, the start. */
function befores(prefix: string): string[] {
  const words = prefix.slice(prefix.search(/[^\d]*$/)).trimStart();
  const marks = prefix.slice(prefix.search(/[^\p{L}\p{N}]*$/u)).trimStart();
  return [...new Set([words, marks, ...(prefix.trim() === '' ? [''] : [])])].filter((before) => before !== '' || prefix.trim() === '');
}

/** Text after a value it ends at: the next word, the next mark, the end. */
function afters(suffix: string, value: string): string[] {
  const rest = suffix.trimStart();
  const word = /^\S+/.exec(rest)?.[0] ?? '';
  const mark = rest[0] && !WORD.test(rest[0]) ? rest[0] : '';
  const space = suffix.startsWith(' ') && !value.includes(' ') ? ' ' : '';
  return [...new Set([word, mark, space, ''])].filter((after, at, all) => after !== '' || at === all.length - 1);
}

/**
 * The window a value shown inside a longer text is read through (`ValueCut`): the text before it and
 * the text after it, each as specific as still stands around the same piece of most of the kind's
 * other records (a sibling given as several texts fits where one of them does), and reading this one
 * back into the value. `at` is where the value stands in `printed`; where it is not known, a value
 * that stands there more than once is cut nowhere.
 */
export function fixCut(printed: string, selected: string, siblings: readonly (string | readonly string[])[], type: FieldType | undefined, at: CutAt | null = null): ValueCut | null {
  const text = norm(printed);
  const value = norm(selected);
  const from = placed(text, value, at);
  if (from < 0 || value === text) return null;
  for (const before of befores(text.slice(0, from))) {
    // The window opens after the first `before` (`cutText`): it must open on this value, not on one alike before it.
    const opens = before === '' ? 0 : text.indexOf(before) + before.length;
    if (DIGIT.test(before) || text.slice(opens, from).trim() !== '') continue;
    for (const after of afters(text.slice(from + value.length), value)) {
      const cut = { before, after };
      const own = cutText(text, cut, type);
      if (own === null || norm(own) !== (type === 'number' || type === 'rating' ? norm(cutText(value, { before: '', after: '' }, type) ?? '') : value)) continue;
      const fitsText = (sibling: string): boolean => cutText(sibling, cut, type) !== null && (after === '' || norm(sibling).includes(after, norm(sibling).indexOf(before) + before.length));
      const fits = (sibling: string | readonly string[]): boolean => (typeof sibling === 'string' ? fitsText(sibling) : sibling.some(fitsText));
      if (siblings.length === 0 || siblings.filter(fits).length * 2 >= siblings.length) return cut;
    }
  }
  return null;
}
