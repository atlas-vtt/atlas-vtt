import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { isPlainRecord } from '../../atlasModel/statblocks/values/fieldValueOf';
import type { Doubt } from '../doubtKind';
import type { StatblockFields } from '../scanJobTypes';
import { sameReading } from './fieldChanges';
import type { DraftStatblock } from './bookDraft';

/**
 * Which of a statblock's doubts still stand: one the user accepted shows nowhere, and one about values
 * shows only while they hold what was read, since a value the user changed was taken care of. Pure.
 */

/**
 * The value at a path: a field's key, or `key.part` for an item of a list by its place, a key of a
 * record, or the key of a list of one-key records as notes of the Fantasy Statblocks layout hold
 * bonuses (`[{ wisdom: 5 }]`).
 */
export function valueAt(fields: StatblockFields, path: string): FieldValue | undefined {
  const dot = path.indexOf('.');
  if (dot < 0) return fields[path];
  const whole = fields[path.slice(0, dot)];
  const part = path.slice(dot + 1);
  if (Array.isArray(whole)) {
    if (/^\d+$/.test(part)) return whole[Number(part)];
    const item = whole.find((each) => isPlainRecord(each) && part in each);
    return isPlainRecord(item) ? item[part] : undefined;
  }
  return isPlainRecord(whole) ? whole[part] : undefined;
}

type Doubted = Pick<DraftStatblock, 'doubts' | 'accepted' | 'read' | 'fields'>;

/** The statblock's doubts that still stand, in the reader's order. */
export function shownDoubts(statblock: Doubted): Doubt[] {
  const accepted = new Set(statblock.accepted ?? []);
  return statblock.doubts.filter((doubt) => !accepted.has(doubt.flag) && doubt.paths.every((path) => sameReading(valueAt(statblock.fields, path), valueAt(statblock.read, path))));
}

/** The value a doubt shows on; null for a doubt about the whole statblock, which the box's menu says. */
export function markOf(doubt: Doubt): string | null {
  return doubt.paths[0] ?? null;
}

/** The doubts as marks on the values they are about: one mark per value, its doubts' words together. */
export function doubtMarks(doubts: readonly Doubt[], words: (doubt: Doubt) => string): Record<string, { text: string }> {
  const texts = new Map<string, string[]>();
  for (const doubt of doubts) {
    const mark = markOf(doubt);
    if (mark !== null) texts.set(mark, [...(texts.get(mark) ?? []), words(doubt)]);
  }
  return Object.fromEntries([...texts].map(([key, said]) => [key, { text: [...new Set(said)].join(' ') }]));
}

/** The stored forms of the doubts shown on a value: what accepting that value dismisses. */
export function flagsOn(doubts: readonly Doubt[], mark: string): string[] {
  return doubts.filter((doubt) => markOf(doubt) === mark).map((doubt) => doubt.flag);
}
