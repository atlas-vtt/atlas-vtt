import type { BookDraft } from './bookDraft';
import { sameValue } from './fieldChanges';

/**
 * What a step of teaching did to one field across a book, from its draft before and after the step was
 * laid over it: the statblocks whose value of the field changed, and those whose value the user had
 * changed or confirmed, which kept it while the new reading reads it otherwise. Only the window can
 * tell the second, since only it knows what the user pinned. Pure.
 */

export interface FixEffect {
  readonly changed: readonly string[];
  readonly kept: readonly string[];
}

export function fixEffect(before: BookDraft, after: BookDraft, key: string): FixEffect {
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
