import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import type { NoteProperties } from '../noteText';

/**
 * A note the user changed since a save wrote it, brought to what the draft asks key by key, against
 * the base: the properties the last save wrote or agreed with. A key only the draft changed takes the
 * draft's value; a key the note changed keeps the note's. The base moves to a key's value only where
 * note and draft agree on it, so a key the note holds otherwise stays the note's at every later save.
 * Pure.
 */

export interface NoteMerge {
  /** Keys to set to the draft's value. */
  readonly set: NoteProperties;
  /** Keys to take out of the note. */
  readonly remove: readonly string[];
  /** Keys the draft and the note both changed, each otherwise: the note's value stayed. */
  readonly kept: readonly string[];
  readonly nextBase: NoteProperties;
}

function canonical(value: FieldValue | undefined): string {
  if (value === undefined) return '';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

/** Two property values alike, whatever order the keys of their records come in; a missing value is like none other. */
export function sameProperty(a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  return canonical(a) === canonical(b);
}

export function sameProperties(a: NoteProperties, b: NoteProperties): boolean {
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => sameProperty(a[key], b[key]));
}

export function mergeNote(base: NoteProperties, ours: NoteProperties, theirs: NoteProperties): NoteMerge {
  const set: Record<string, FieldValue> = {};
  const remove: string[] = [];
  const kept: string[] = [];
  const nextBase: Record<string, FieldValue> = { ...base };
  const agreed = (key: string, value: FieldValue | undefined): void => {
    if (value === undefined) delete nextBase[key];
    else nextBase[key] = value;
  };
  for (const key of new Set([...Object.keys(ours), ...Object.keys(base), ...Object.keys(theirs)])) {
    const was = base[key];
    const mine = ours[key];
    const note = theirs[key];
    const oursChanged = !sameProperty(mine, was);
    if (!oursChanged) continue;
    if (sameProperty(note, was)) {
      if (mine === undefined) remove.push(key);
      else set[key] = mine;
      agreed(key, mine);
    } else if (sameProperty(note, mine)) {
      agreed(key, mine);
    } else {
      kept.push(key);
    }
  }
  return { set, remove, kept, nextBase };
}
