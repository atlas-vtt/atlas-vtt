import type { FieldKey, FieldValue } from '../../src/atlasModel/statblocks/model/templateTypes';
import type { BookLine, StatRecord } from '../../src/detect/detectTypes';
import { norm } from '../../src/detect/textNorm';
import type { RecordResult } from '../../src/textReader/fill/fillTypes';
import type { GoldenStatblock } from './corpusBooks';
import { sameValue } from './sameValue';
import type { TemplateFields } from './scoreFields';

/**
 * The user correcting one statblock of a Book no profile knows, as the teach flow asks: they start
 * from what the rules read, leave what is right alone, pick on the page each wrong value whose text
 * the statblock prints, type the others and clear what should be empty. What they left alone and
 * what they picked is the example the kind is taught from; what they typed and cleared fixes this
 * statblock only. The truth stands in for the user's eye.
 */

export interface Correction {
  readonly picks: readonly FieldKey[];
  readonly types: readonly FieldKey[];
  readonly clears: readonly FieldKey[];
  /** The values confirmed by leaving them alone or picking them: what `ruleFromExample` is given. */
  readonly taught: Readonly<Record<FieldKey, FieldValue>>;
}

export function actionsOf(correction: Correction): number {
  return correction.picks.length + correction.types.length + correction.clears.length;
}

/** The keys a truth holds a value for that the scoring counts, as `scoreFields` counts them. */
export function scoredKeys(golden: GoldenStatblock, fields: TemplateFields): FieldKey[] {
  return Object.entries(golden.fields).flatMap(([key, truth]) => {
    if (!fields.has(key) || key === 'image' || truth === null || truth === '' || (Array.isArray(truth) && truth.length === 0)) return [];
    return [key];
  });
}

/** A value the truth has no key for, read anyway. */
export function extraKeys(golden: GoldenStatblock, result: RecordResult): FieldKey[] {
  return Object.entries(result.fields).flatMap(([key, field]) => (key in golden.fields || key === 'image' || field.value === undefined ? [] : [key]));
}

/** Text compared as a pick finds it: case, spacing, line-end hyphens and emphasis marks left out. */
export function squash(text: string): string {
  return norm(text).toLowerCase().replace(/[*_]/g, '').replace(/[\s\u00ad-]+/g, '');
}

/** Whether every part of `value` is printed in `text`, so the user can pick it there. */
export function printedIn(value: unknown, text: string): boolean {
  if (typeof value === 'number') return text.includes(String(Math.abs(value)));
  if (typeof value === 'string') return squash(value).length > 0 && text.includes(squash(value));
  if (Array.isArray(value)) return value.length > 0 && value.every((item) => printedIn(item, text));
  if (value && typeof value === 'object') {
    const parts = Object.values(value).filter((part) => part !== null && part !== '' && part !== undefined);
    return parts.length > 0 && parts.every((part) => printedIn(part, text));
  }
  return false;
}

/** The record's lines as one squashed text, for `printedIn`. */
export function recordText(lines: readonly BookLine[], record: StatRecord): string {
  return squash([...record.nameLines, ...record.lines].map((index) => lines[index]?.text ?? '').join(' '));
}

export function correct(golden: GoldenStatblock, result: RecordResult, fields: TemplateFields, text: string): Correction {
  const picks: FieldKey[] = [];
  const types: FieldKey[] = [];
  const taught: Record<FieldKey, FieldValue> = {};
  for (const key of scoredKeys(golden, fields)) {
    const truth = golden.fields[key];
    const type = fields.get(key)?.type;
    if (!type) continue;
    if (sameValue(truth, result.fields[key]?.value, type, key)) taught[key] = truth as FieldValue;
    else if (printedIn(truth, text)) {
      picks.push(key);
      taught[key] = truth as FieldValue;
    } else types.push(key);
  }
  return { picks, types, clears: extraKeys(golden, result), taught };
}

/**
 * One wrong pick: the first picked scalar value (else the first right one past the name) confirmed
 * as the text of the next scalar value the statblock prints, as a click on the neighbouring words
 * would. Null where the statblock has no two such values.
 */
export function withWrongPick(correction: Correction, golden: GoldenStatblock, text: string): { correction: Correction; key: FieldKey; wrong: FieldValue } | null {
  const scalar = (key: FieldKey): boolean => {
    const value = correction.taught[key];
    return key !== 'name' && (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && printedIn(value, text);
  };
  const keys = Object.keys(correction.taught).filter(scalar);
  const key = correction.picks.find(scalar) ?? keys[0];
  if (!key) return null;
  const wrongKey = keys.slice(keys.indexOf(key) + 1).concat(keys.slice(0, keys.indexOf(key))).find((other) => String(golden.fields[other]) !== String(golden.fields[key]));
  const wrong = wrongKey ? correction.taught[wrongKey] : undefined;
  if (wrong === undefined) return null;
  const picks = correction.picks.includes(key) ? correction.picks : [...correction.picks, key];
  return { correction: { ...correction, picks, taught: { ...correction.taught, [key]: wrong } }, key, wrong };
}
