import type { BookDraft } from '../scanJob/book/bookDraft';
import { changedKeys } from '../scanJob/book/fieldChanges';
import { statblockAt } from '../scanJob/book/ground';
import type { BookCorrection } from './bookCorrection';

/** What the user's last correction did: the statblocks that show other values than before, and those of them not looked at yet. */
export interface CorrectionResult {
  readonly correction: BookCorrection;
  readonly changed: readonly string[];
  readonly unseen: readonly string[];
}

/** `before` and `after`: the draft the correction was made on, and the one its reading was laid over. */
export function correctionResult(correction: BookCorrection, before: BookDraft, after: BookDraft): CorrectionResult {
  const was = new Map(before.statblocks.map((statblock) => [statblock.id, statblock]));
  const changed = after.statblocks.filter((statblock) => {
    const old = was.get(statblock.id);
    return old !== undefined && changedKeys({ read: old.fields, fields: statblock.fields }).length > 0;
  }).map((statblock) => statblock.id);
  const own = statblockAt(after.statblocks, correction.statblock)?.id ?? null;
  return { correction, changed, unseen: changed.filter((id) => id !== own) };
}
