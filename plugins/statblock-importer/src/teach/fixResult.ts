import type { BookDraft } from '../scanJob/book/bookDraft';
import { fixEffect } from '../scanJob/book/fixEffect';
import { statblockAt } from '../scanJob/book/teachMerge';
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

/**
 * What `fix` did in the reading laid over the draft `before`, now `after`; `fixes` and `outcomes`: the teaching's fixes and
 * what became of each. `null` for a fix the reading did not read.
 */
export function fixResult(fix: FieldFix, fixes: readonly FieldFix[], outcomes: readonly FixOutcome[], before: BookDraft, after: BookDraft): FixResult | null {
  if (!fixes.includes(fix)) return null;
  const effect = fixEffect(before, after, fix.key);
  const own = statblockAt(after.statblocks, fix.statblock)?.id ?? null;
  const outcome = outcomes[fixes.indexOf(fix)];
  const differ = (outcome?.contradicts ?? []).flatMap((index) => fixes[index] ?? []);
  return {
    fix,
    reach: outcome?.reach ?? 'none',
    changed: effect.changed,
    kept: effect.kept,
    differ,
    unseen: effect.changed.filter((id) => id !== own),
  };
}
