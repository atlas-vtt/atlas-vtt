import { escapePatternText } from '../../atlasModel/statblocks/expressions/patternParse';
import type { FieldKey, FieldValue, TemplateField } from '../../atlasModel/statblocks/model/templateTypes';
import { compileReader } from '../align/patternReader';
import { norm } from '../../detect/textNorm';
import { textOf } from '../teach/exampleValues';

/**
 * A display pattern from a line and the values the user confirmed for it: each confirmed value
 * found in the line becomes `{key}`, the rest stays literal. The pattern is kept only when Atlas's
 * pattern syntax reads the line back into exactly those values.
 */

/** The text a value is printed as: numbers as written, signed values with their sign. */
function printedForms(value: FieldValue): string[] {
  if (typeof value === 'number') return [String(value), `+${value}`, String(value).replace('-', '\u2212')];
  if (typeof value === 'string') return [value];
  return [];
}

interface Hit {
  readonly start: number;
  readonly end: number;
  readonly key: FieldKey;
}

function isBoundary(text: string, at: number): boolean {
  const char = text[at];
  return char === undefined || !/[\p{L}\p{N}]/u.test(char);
}

function findHits(line: string, values: Readonly<Record<FieldKey, FieldValue>>): Hit[] {
  const hits: Hit[] = [];
  const entries = Object.entries(values).flatMap(([key, value]) => printedForms(value).map((form) => ({ key, form: norm(form) })))
    .filter((entry) => entry.form.length > 0)
    .sort((a, b) => b.form.length - a.form.length);
  for (const { key, form } of entries) {
    if (hits.some((hit) => hit.key === key)) continue;
    let from = 0;
    while (from <= line.length) {
      const at = line.indexOf(form, from);
      if (at < 0) break;
      const end = at + form.length;
      if (isBoundary(line, at - 1) && isBoundary(line, end) && !hits.some((hit) => at < hit.end && end > hit.start)) {
        hits.push({ start: at, end, key });
        break;
      }
      from = at + 1;
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}

/** The pattern that reads `line` into the given values, or null. */
export function patternFromExample(line: string, values: Readonly<Record<FieldKey, FieldValue>>, fields: ReadonlyMap<FieldKey, TemplateField>): string | null {
  const text = norm(line);
  const hits = findHits(text, values);
  if (!hits.length) return null;
  let pattern = '';
  let at = 0;
  for (const hit of hits) {
    pattern += escapePatternText(text.slice(at, hit.start)) + `{${hit.key}}`;
    at = hit.end;
  }
  pattern += escapePatternText(text.slice(at));
  const literal = pattern.replace(/\{[^}]*\}/g, '');
  // A number left in the literal text is a value the example did not account for; a lone capture
  // without literals reads any line, and prose around a single value is no pattern.
  if (/\d/.test(literal) || (hits.length < 2 && (!literal.trim() || /[\p{L}]{4,}/u.test(literal)))) return null;
  const read = compileReader(pattern, fields)?.read(text);
  if (!read) return null;
  for (const hit of hits) {
    const want = values[hit.key];
    if (want === undefined || norm(textOf(read.values[hit.key])) !== norm(textOf(want))) return null;
  }
  return pattern;
}
