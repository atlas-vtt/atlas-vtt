/**
 * A page stamps what it writes into its book (`by`, its name for the device, and `n`, counted up on that
 * device, beside the message's own fields) and keeps it until the GM's Atlas says what became of it:
 * `taken`, `refused` (the whole book follows, as for any refused write), or `later` where the player
 * wrote more than their rate and the page is to send it again. The GM's Atlas remembers the last write it
 * took from each device (`TakenWrites`), so one that comes again, its answer lost, is answered as taken
 * and not done twice. A GM below `NOTES_GM_LEVEL` leaves the stamp unread and answers none.
 */
export interface BookTaken {
  readonly t: 'book-taken';
  readonly n: number;
  /** The device the write was made on, where it named one: an answer to the page before a reload may reach the one after it. */
  readonly by?: string;
  readonly outcome: TakenOutcome;
}

export type TakenOutcome = 'taken' | 'refused' | 'later';

/** What tells a write from every other of its player: the device it was made on, null from a page that names none, and its number there. */
export interface WriteStamp {
  readonly by: string | null;
  readonly n: number;
}

/** The number of the last write taken from each of a player's devices, the device that wrote last at the end. */
export type TakenWrites = readonly (readonly [by: string, n: number])[];

/** The highest number a page gives a write; its device goes by another name after it. */
export const MAX_WRITE_NUMBER = 9_999_999;
/** How many devices of a player are remembered. */
export const MAX_WRITERS = 16;
/** A device's name for its writes: eight hexadecimal digits. */
const WRITER = /^[0-9a-f]{8}$/;

const OUTCOMES: readonly unknown[] = ['taken', 'refused', 'later'];
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= MAX_WRITE_NUMBER;
export const isWriter = (value: unknown): value is string => typeof value === 'string' && WRITER.test(value);

/** The stamp a page gave a write, or null for one that has none. */
export const writeStamp = (body: Readonly<Record<string, unknown>>): WriteStamp | null => (isNumber(body.n) ? { by: isWriter(body.by) ? body.by : null, n: body.n } : null);

/** The number of the last write taken from the device `by`; 0 for none. */
export const takenUpTo = (taken: TakenWrites, by: string): number => taken.find(([writer]) => writer === by)?.[1] ?? 0;

/** What is taken once the device `by` had its write `n` taken; the devices that wrote longest ago are forgotten. */
export const withTaken = (taken: TakenWrites, by: string, n: number): TakenWrites => [...taken.filter(([writer]) => writer !== by), [by, n] as const].slice(-MAX_WRITERS);

/** The writes taken as the page, or the GM's file, reads them; an entry that does not read is left out. */
export function parseTakenWrites(value: unknown): TakenWrites {
  if (!Array.isArray(value)) return [];
  const read = new Map((value as readonly unknown[]).flatMap((entry): [string, number][] => (Array.isArray(entry) && isWriter(entry[0]) && isNumber(entry[1]) ? [[entry[0], entry[1]]] : [])));
  return [...read].slice(-MAX_WRITERS);
}

/** The GM's answer to a stamped write as the page reads it, or null for anything malformed. */
export function parseBookTaken(value: Record<string, unknown>): BookTaken | null {
  return isNumber(value.n) && OUTCOMES.includes(value.outcome) ? { t: 'book-taken', n: value.n, ...(isWriter(value.by) && { by: value.by }), outcome: value.outcome as TakenOutcome } : null;
}
