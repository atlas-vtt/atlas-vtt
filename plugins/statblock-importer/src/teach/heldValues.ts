import type { FieldFix, FixOutcome } from '../textReader/teach/fixes/fixTypes';
import type { BookTeaching } from './bookTeaching';

/**
 * Values the book view would set at once on a book the scan reader read, held until a step says whether it reached the
 * statblock fixed: where it did, the step's own reading of the fix stands, worked out as on a book with text
 * (`fixedValue`, laid over the scan reader's reading by `overScanned`); where it did not, or the step failed, the value
 * the view worked out is set after all.
 */
export class HeldValues {
  private held: { readonly fix: FieldFix; readonly set: () => void }[] = [];

  hold(fix: FieldFix, set: () => void): void {
    this.held = [...this.held.filter((each) => each.fix !== fix), { fix, set }];
  }

  /** After a step through `teaching`: sets the values of the fixes it reached no statblock of, and lets go of those it told of. */
  settle(teaching: BookTeaching, outcomes: readonly FixOutcome[]): void {
    const fixes = teaching.fixes ?? [];
    const told = this.held.filter((each) => fixes.includes(each.fix));
    this.held = this.held.filter((each) => !told.includes(each));
    for (const each of told) {
      const reach = outcomes.find((outcome) => outcome.fix === fixes.indexOf(each.fix))?.reach;
      if (reach === undefined || reach === 'none') each.set();
    }
  }

  /** The step failed: every value held is set. */
  failed(): void {
    const held = this.held;
    this.held = [];
    for (const each of held) each.set();
  }
}
