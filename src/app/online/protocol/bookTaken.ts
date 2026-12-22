/**
 * A page numbers what it writes into its book (`n`, beside the message's own fields) and keeps it until
 * the GM's Atlas says what became of it: `taken`, `refused` (the whole book follows, as for any refused
 * write), or `later` where the player wrote more than their rate and the page is to send it again.
 * A GM below `NOTES_GM_LEVEL` leaves the number unread and answers none.
 */
export interface BookTaken {
  readonly t: 'book-taken';
  readonly n: number;
  readonly outcome: TakenOutcome;
}

export type TakenOutcome = 'taken' | 'refused' | 'later';

const OUTCOMES: readonly unknown[] = ['taken', 'refused', 'later'];
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= MAX_WRITE_NUMBER;

/** The highest number a page gives a write; it starts anew after it. */
export const MAX_WRITE_NUMBER = 9_999_999;

/** The number a page gave a write, or null for one that has none. */
export const writeNumber = (body: Readonly<Record<string, unknown>>): number | null => (isNumber(body.n) ? body.n : null);

/** The GM's answer to a numbered write as the page reads it, or null for anything malformed. */
export function parseBookTaken(value: Record<string, unknown>): BookTaken | null {
  return isNumber(value.n) && OUTCOMES.includes(value.outcome) ? { t: 'book-taken', n: value.n, outcome: value.outcome as TakenOutcome } : null;
}
