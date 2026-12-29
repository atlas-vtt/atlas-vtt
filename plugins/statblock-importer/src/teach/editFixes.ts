import type { BookDraft, DraftStatblock } from '../scanJob/book/bookDraft';
import { sameValue } from '../scanJob/book/fieldChanges';
import { boxesOf } from '../scanJob/book/ground';
import type { StatblockFields } from '../scanJob/scanJobTypes';
import type { FieldFix, FixValue } from '../textReader/teach/fixes/fixTypes';
import { sameStatblock, withFixes, type BookTeaching } from './bookTeaching';

/** An edit of a statblock's values in Atlas's sheet, and what each value teaches, known only once the words of its page are read. */
export interface TaughtEdit {
  /** The statblock as it stood before the edit. */
  readonly before: DraftStatblock;
  /** Its values after it. */
  readonly values: StatblockFields;
  readonly taught: readonly { readonly key: string; readonly value: FixValue }[];
}

/** `draft` with the statblock as it stood before the edit: what the edit did is told against it. */
export function beforeEdit({ before }: TaughtEdit, draft: BookDraft): BookDraft {
  return { ...draft, statblocks: draft.statblocks.map((each) => (each.id === before.id ? before : each)) };
}

/**
 * A teaching with what `edit` taught, for the statblocks it stands beside: the fixes of the values that are still as the
 * edit left them, on the statblock as it is framed there. The teaching itself where none is: the edit was taken back, or
 * another took its place. Asked for one teaching again it hands back the same one. Pure but for that memory.
 */
export function withEdit(edit: TaughtEdit): (teaching: BookTeaching, statblocks: readonly DraftStatblock[]) => BookTeaching {
  const made: FieldFix[] = [];
  const given = new Map<BookTeaching, { readonly fixes: readonly FieldFix[]; readonly teaching: BookTeaching }[]>();
  const fixOf = (statblock: DraftStatblock, key: string, value: FixValue): FieldFix => {
    const frame = boxesOf(statblock);
    const known = made.find((fix) => fix.key === key && sameStatblock(fix.statblock, frame));
    if (known) return known;
    const fix = { statblock: frame, key, value };
    made.push(fix);
    return fix;
  };
  return (teaching, statblocks) => {
    const statblock = statblocks.find((each) => each.id === edit.before.id);
    const fixes = statblock ? edit.taught.flatMap(({ key, value }) => (sameValue(statblock.fields[key], edit.values[key]) ? [fixOf(statblock, key, value)] : [])) : [];
    if (fixes.length === 0) return teaching;
    const before = given.get(teaching) ?? [];
    const known = before.find((each) => each.fixes.length === fixes.length && each.fixes.every((fix, at) => fix === fixes[at]));
    if (known) return known.teaching;
    const next = withFixes(teaching, fixes);
    given.set(teaching, [...before, { fixes, teaching: next }]);
    return next;
  };
}
