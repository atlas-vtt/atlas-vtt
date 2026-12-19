import { FIELD_MEANINGS, FIELD_TYPES, type FieldMeaning, type FieldType } from '../atlasModel/statblocks/model/templateTypes';
import { captureNumbers, literalFits } from './fieldHints';
import { compileLabelPattern } from './labelPattern';
import { isLabelSized, PROFILE_LIMITS } from './profileLimits';
import type { FieldHint, ProfilePattern } from './profileTypes';

/**
 * The small checks profile validation is made of. Each reads an untrusted value at a path, adds a
 * sentence to `problems` when it is wrong and returns the clean value (copied, never the input
 * object) or `undefined`. `strict` refuses keys the format does not know; a profile of a newer
 * format is read without it.
 */

export interface Checker {
  readonly problems: string[];
  readonly strict: boolean;
}

export type Raw = Readonly<Record<string, unknown>>;

export function problem(check: Checker, path: string, sentence: string): undefined {
  check.problems.push(`${path}: ${sentence}`);
  return undefined;
}

export function record(check: Checker, value: unknown, path: string, keys: readonly string[]): Raw | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return problem(check, path, 'must be an object.');
  const raw = value as Raw;
  if (check.strict) {
    const unknown = Object.keys(raw).filter((key) => !keys.includes(key));
    if (unknown.length) return problem(check, path, `has keys a reading profile does not have (${unknown.slice(0, 3).join(', ')}).`);
  }
  return raw;
}

export function list<T>(check: Checker, value: unknown, path: string, max: number, item: (entry: unknown, path: string) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return problem(check, path, 'must be a list.');
  if (value.length > max) return problem(check, path, `holds more than ${max} entries.`);
  const out: T[] = [];
  for (let index = 0; index < value.length; index++) {
    const entry = item(value[index] as unknown, `${path}[${index}]`);
    if (entry === undefined) return undefined;
    out.push(entry);
  }
  return out;
}

/** Control characters are never part of a name, a font or a look. */
function holdsControl(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

export function text(check: Checker, value: unknown, path: string, max: number): string | undefined {
  if (typeof value !== 'string' || value.length === 0) return problem(check, path, 'must be a text.');
  if (value.length > max) return problem(check, path, `is longer than ${max} characters.`);
  if (holdsControl(value)) return problem(check, path, 'holds control characters.');
  return value;
}

export function integer(check: Checker, value: unknown, path: string, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return problem(check, path, `must be a whole number from ${min} to ${max}.`);
  return value;
}

export function bool(check: Checker, value: unknown, path: string): boolean | undefined {
  return typeof value === 'boolean' ? value : problem(check, path, 'must be true or false.');
}

/** Each alternative of a label pattern names a label, never a phrase: label-sized once its classes are read as one character. */
export function labelPattern(check: Checker, value: unknown, path: string): string | undefined {
  if (typeof value !== 'string') return problem(check, path, 'must be a label pattern.');
  const compiled = compileLabelPattern(value);
  if (!compiled.ok) return problem(check, path, compiled.problem);
  const sized = value.split('|').every((part) => isLabelSized(part.replace(/\\s/g, ' ').replace(/\\d/g, '0').replace(/[?+]/g, '')));
  return sized ? value : problem(check, path, `is longer than a label (${PROFILE_LIMITS.labelWords} words, ${PROFILE_LIMITS.labelLength} characters).`);
}

/** Lower-case words, as the reading normalises labels and heads, no longer than a label. */
export function labelWords(check: Checker, value: unknown, path: string): string | undefined {
  if (typeof value !== 'string' || !/^[a-z0-9]+(?: [a-z0-9]+)*$/.test(value)) return problem(check, path, 'must be lower-case words.');
  return isLabelSized(value) ? value : problem(check, path, `is longer than a label (${PROFILE_LIMITS.labelWords} words, ${PROFILE_LIMITS.labelLength} characters).`);
}

/** Spaces a font name or look may hold: a family of up to four words ("Times New Roman"), never a sentence. */
const NAME_SPACES = 3;

/** A font face or family: printed names never run to a phrase. */
export function fontName(check: Checker, value: unknown, path: string): string | undefined {
  const name = text(check, value, path, PROFILE_LIMITS.fontLength);
  return name !== undefined && (name.match(/\s/g)?.length ?? 0) > NAME_SPACES ? problem(check, path, 'is not a font name.') : name;
}

/** A look (`family~advance|size|colour`) or tone (`family|colour|weight`). */
export function look(check: Checker, value: unknown, path: string): string | undefined {
  const found = text(check, value, path, PROFILE_LIMITS.lookLength);
  return found !== undefined && (found.match(/\s/g)?.length ?? 0) > NAME_SPACES ? problem(check, path, 'is not a look.') : found;
}

/** A line's shape (`lineShape`): its case, digits or words, and its marks; no letters of its own. */
export function lineShapeText(check: Checker, value: unknown, path: string): string | undefined {
  const shape = text(check, value, path, PROFILE_LIMITS.shapeLength);
  return shape !== undefined && !/^(?:none|caps|title|lower)\|(?:digits|words)\|[^\p{L}\p{N}\s]*$/u.test(shape) ? problem(check, path, 'is not a line shape.') : shape;
}

export function oneOf<T extends string>(check: Checker, value: unknown, path: string, options: readonly T[]): T | undefined {
  return typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : problem(check, path, `must be one of ${options.join(', ')}.`);
}

export function hint(check: Checker, value: unknown, path: string): FieldHint | undefined {
  const raw = record(check, value, path, ['label', 'type', 'meaning']);
  if (!raw) return undefined;
  const label = labelWords(check, raw.label, `${path}.label`);
  const type = oneOf<FieldType>(check, raw.type, `${path}.type`, FIELD_TYPES);
  if (label === undefined || type === undefined) return undefined;
  if (raw.meaning === undefined) return { label, type };
  const meaning = oneOf<FieldMeaning>(check, raw.meaning, `${path}.meaning`, FIELD_MEANINGS);
  return meaning === undefined ? undefined : { label, type, meaning };
}

export function hintOrNull(check: Checker, value: unknown, path: string): FieldHint | null | undefined {
  return value === null ? null : hint(check, value, path);
}

export function pattern(check: Checker, value: unknown, path: string): ProfilePattern | undefined {
  const raw = record(check, value, path, ['pattern', 'fields']);
  if (!raw) return undefined;
  const source = text(check, raw.pattern, `${path}.pattern`, PROFILE_LIMITS.patternLength);
  const fields = list(check, raw.fields, `${path}.fields`, PROFILE_LIMITS.patternFields, (entry, at) => hint(check, entry, at));
  if (source === undefined || fields === undefined) return undefined;
  if (!literalFits(source)) return problem(check, `${path}.pattern`, 'holds more text than a label.');
  const numbers = captureNumbers(source);
  if (!numbers.length || numbers.some((number) => number >= fields.length)) return problem(check, `${path}.pattern`, 'must number its captures from 0, one per field hint.');
  if (/(?<!\\)\{(?!\d+[}|])/.test(source)) return problem(check, `${path}.pattern`, 'may capture only numbered fields.');
  return { pattern: source, fields };
}
