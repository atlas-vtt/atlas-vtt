import type { StatRecord } from '../../../detect/detectTypes';
import type { ReadStatblock } from '../../../scanJob/scanJobTypes';
import type { RecordResult } from '../../fill/fillTypes';
import type { BoxedStatblock } from '../boxes/boxTypes';
import { bestRecord } from '../boxes/learnFromBoxes';
import type { PlacedFix } from './fixTypes';

/**
 * The value a screen asks the user about next, and every value left to ask about. A book sets every
 * statblock of a kind alike, so the unit is one field of one kind: the field the most statblocks of a
 * kind hold unsure (empty where the kind usually fills it, or read with a doubt), and of those the
 * statblock read least surely. A doubt weighs half an empty value: measured, a value read with a
 * doubt is often right, so asking about it gains less than asking about one never read. A value shown
 * with a field-check doubt is unsure. A field is checked for the statblocks of the fixed statblock's
 * detection kind where a fix changed that kind's rule for it, not for the other kinds read into the same
 * template, which may set the field elsewhere; any other fix checks only its own statblock's field. Pure.
 */

/** What an unsure value read counts for against an empty one, choosing the field to ask about. */
const DOUBT_WEIGHT = 0.5;

function weight(group: readonly ValueCheck[]): number {
  return group.reduce((sum, each) => sum + (each.why === 'empty' ? 1 : DOUBT_WEIGHT), 0);
}

/** An empty value before one read with a doubt, then the one read least surely. */
function asksFirst(a: ValueCheck, b: ValueCheck): number {
  if (a.why !== b.why) return a.why === 'empty' ? -1 : 1;
  return a.certainty - b.certainty;
}

export interface ValueCheck {
  readonly statblock: BoxedStatblock;
  readonly key: string;
  /** `empty`: the kind usually fills the field and this statblock does not; `doubt`: read, but unsure or not fitting the field. */
  readonly why: 'empty' | 'doubt';
  readonly certainty: number;
}

export interface CheckState {
  /** The value asked about next: the first of `unsure`. */
  readonly check: ValueCheck | null;
  /** Fields of a kind that some statblock still holds unsure. */
  readonly toCheck: number;
  /**
   * Every value held unsure, one per statblock and field, in the order they would be asked: the field of a kind most
   * statblocks hold unsure first. An answer that teaches the kind settles every value of its group at once.
   */
  readonly unsure: readonly ValueCheck[];
}

/** A statblock of this step: its frame, its record and what the rules read of it, and the values it shows. */
export interface CheckedStatblock {
  readonly frame: BoxedStatblock;
  readonly record: StatRecord | null;
  readonly result: RecordResult | null;
  readonly shown: ReadStatblock;
}

/** `ruled`: the fixes (by index) that changed a rule of their kind. */
export function nextCheck(statblocks: readonly CheckedStatblock[], fixes: readonly PlacedFix[], kind: (record: StatRecord | null) => string | null, ruled: ReadonlySet<number>): CheckState {
  const checked = new Set(fixes.flatMap(({ fix, record }, index) => (ruled.has(index) && record ? [`${record.variant}\u0000${fix.key}`] : [])));
  const frames = statblocks.map((each) => each.frame);
  const own = new Set(fixes.map(({ fix }) => `${bestRecord(fix.statblock, frames) ?? -1}\u0000${fix.key}`));
  const groups = new Map<string, ValueCheck[]>();
  statblocks.forEach(({ frame, record, result, shown }, index) => {
    for (const field of Object.values(result?.fields ?? {})) {
      const id = `${kind(record) ?? ''}\u0000${field.key}`;
      const empty = field.status === 'missing' && shown.fields[field.key] === undefined;
      const doubted = shown.doubts.some((doubt) => doubt.kind === 'field-check' && doubt.paths.includes(field.key));
      const doubt = (field.status === 'check' || field.status === 'misfit' || doubted) && shown.fields[field.key] !== undefined;
      if ((record && checked.has(`${record.variant}\u0000${field.key}`)) || own.has(`${index}\u0000${field.key}`) || (!empty && !doubt)) continue;
      groups.set(id, [...(groups.get(id) ?? []), { statblock: frame, key: field.key, why: empty ? 'empty' : 'doubt', certainty: empty ? 0 : field.confidence }]);
    }
  });
  const unsure = [...groups.values()].sort((a, b) => weight(b) - weight(a)).flatMap((group) => [...group].sort(asksFirst));
  return { check: unsure[0] ?? null, toCheck: groups.size, unsure };
}
