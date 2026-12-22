/** Why nobody tells for sure what of a note is hidden. */
export type Doubt = 'a comment mark (%% or <!--)' | 'an element of HTML that hides its words' | 'a block of code (```)';

/** What was found hidden in a note, and from where on that is in doubt. */
export class Findings {
  readonly hidden: Uint8Array;
  /** The comments among what is hidden. */
  readonly comments: (readonly [from: number, to: number])[] = [];
  /** Where the first part begins that is in doubt; Infinity for none. */
  doubtFrom = Infinity;
  doubt: Doubt | null = null;

  constructor(length: number) {
    this.hidden = new Uint8Array(length);
  }

  hide(from: number, to: number): void {
    this.hidden.fill(1, from, to);
  }

  hideComment(from: number, to: number): void {
    this.hide(from, to);
    this.comments.push([from, to]);
  }

  /** From `at` on nothing goes to a player, `why` for the GM's console. */
  inDoubt(at: number, why: Doubt): void {
    if (at >= this.doubtFrom) return;
    this.doubtFrom = at;
    this.doubt = why;
  }
}
