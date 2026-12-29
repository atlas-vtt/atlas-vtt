import type { DraftAction } from '../scanJob/book/draftReducer';
import type { FieldFix, FixOutcome } from '../textReader/teach/fixes/fixTypes';
import type { BookHistory } from './BookHistory';
import type { BookTeaching } from './bookTeaching';

/** A value the book view would set at once, on the statblock fixed; `undefined`: it is cleared. */
export type HeldValue = Pick<Extract<DraftAction, { type: 'setField' }>, 'id' | 'key' | 'value'>;

/** Whether `teaching` holds `fix`, also where the statblock it was made on was framed anew since. */
function holdsFix(teaching: BookTeaching, fix: FieldFix): boolean {
  return teaching.fixes?.some((each) => each.value === fix.value) ?? false;
}

/**
 * Values the book view would set at once on a book the scan reader read, held until a step says whether it reached the
 * statblock fixed: where it did, the step's own reading of the fix stands, worked out as on a book with text
 * (`fixedValue`, laid over the scan reader's reading by `overScanned`); where it did not, or the step failed, the value
 * the view worked out is set after all, in the Draft and every step that holds the fix (`BookHistory.late`). A fix the user took back waits, for it may come again.
 */
export class HeldValues {
  private held: { readonly fix: FieldFix; readonly value: HeldValue }[] = [];

  constructor(private readonly history: Pick<BookHistory, 'late'>) {}

  hold(fix: FieldFix, value: HeldValue): void {
    this.held = [...this.held.filter((each) => each.fix !== fix), { fix, value }];
  }

  /** After a step through `teaching`, which said what became of its fixes, or failed and said nothing: sets the values of those it reached no statblock of, and lets go of all of them. */
  settle(teaching: BookTeaching, outcomes: readonly FixOutcome[]): void {
    const told = this.held.filter(({ fix }) => holdsFix(teaching, fix));
    this.held = this.held.filter((each) => !told.includes(each));
    for (const { fix, value } of told) {
      const reach = outcomes.find((outcome) => teaching.fixes?.[outcome.fix]?.value === fix.value)?.reach ?? 'none';
      if (reach === 'none') this.history.late({ type: 'setField', ...value }, (taught) => holdsFix(taught, fix));
    }
  }
}
