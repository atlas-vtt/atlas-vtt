import type { BookDraft } from '../scanJob/book/bookDraft';
import { sameValue } from '../scanJob/book/fieldChanges';
import type { FieldFix, FixOutcome } from '../textReader/teach/fixes/fixTypes';

/**
 * What the screen says of the fix the user made last, once a step read the Book with it: whether its
 * rule reached the statblock's kind, its own statblock only or nothing; the statblocks whose value
 * changed and those whose confirmed or changed value stayed (`fixEffect`); the earlier fixes of the
 * same field the rules now read otherwise; and the changed statblocks the user has not looked at yet,
 * which carry a mark until they do. Pure.
 */
export interface FixResult {
  readonly fix: FieldFix;
  readonly reach: FixOutcome['reach'];
  readonly changed: readonly string[];
  readonly kept: readonly string[];
  readonly differ: readonly FieldFix[];
  readonly unseen: readonly string[];
}

/** The statblocks whose value of the field changed, and those whose value the user had changed or confirmed, which kept it while the new reading reads it otherwise. */
export function fixEffect(before: BookDraft, after: BookDraft, key: string): Pick<FixResult, 'changed' | 'kept'> {
  const old = new Map(before.statblocks.map((statblock) => [statblock.id, statblock]));
  const changed: string[] = [];
  const kept: string[] = [];
  for (const statblock of after.statblocks) {
    const was = old.get(statblock.id);
    if (!was) continue;
    if (!sameValue(statblock.fields[key], was.fields[key])) changed.push(statblock.id);
    else if (!sameValue(statblock.read[key], was.read[key]) && !sameValue(statblock.read[key], statblock.fields[key])) kept.push(statblock.id);
  }
  return { changed, kept };
}

/**
 * What `fix` did in the reading laid over the draft `before`, now `after`; `fixes` and `outcomes`: the teaching's fixes and
 * what became of each. `null` for a fix the reading did not read.
 */
export function fixResult(fix: FieldFix, fixes: readonly FieldFix[], outcomes: readonly FixOutcome[], before: BookDraft, after: BookDraft): FixResult | null {
  if (!fixes.includes(fix)) return null;
  const effect = fixEffect(before, after, fix.key);
  const outcome = outcomes[fixes.indexOf(fix)];
  const differ = (outcome?.contradicts ?? []).flatMap((index) => fixes[index] ?? []);
  return { fix, reach: outcome?.reach ?? 'none', ...effect, differ, unseen: effect.changed.filter((id) => id !== fix.statblock.id) };
}
