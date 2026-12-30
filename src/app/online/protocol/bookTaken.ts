/**
 * A page stamps what it writes into its book, beside the message's own fields: `by`, its name for the
 * device, `n`, counted up on that device, and `on`, what the thing it writes read as it did (`writeBase`).
 * One such write is under way at a time; it stays as it is and goes again until the GM's Atlas says what
 * became of it. `taken`, `refused`, or `both`: the thing, or the character, is another by now, nothing was
 * written, and the page looks at its book again. After the last two the whole book follows. `later`: the
 * GM's Atlas could not look at it yet, or the player wrote more than their rate, and it is to come again.
 * The GM's Atlas remembers the last write of each device and what became of it (`TakenWrites`), so one that
 * comes again, its answer lost, is answered as it was and not done twice. A GM below `NOTES_GM_LEVEL`
 * leaves the stamp unread and answers none.
 */
export interface BookTaken extends Pick<WriteStamp, 'by' | 'n'> {
  readonly t: 'book-taken';
  readonly outcome: TakenOutcome;
}

/** What became of a write, for good. */
export type WriteOutcome = 'taken' | 'refused' | 'both';
export type TakenOutcome = WriteOutcome | 'later';

/** What tells a write from every other of its player: the device it was made on and its number there; and what it was made on. */
export interface WriteStamp {
  readonly by: string;
  readonly n: number;
  /** `writeBase` of what the page held, or its character alone (`characterBase`); without it the write is made whatever the GM's Atlas holds and whoever is played. */
  readonly on?: string;
}

/** The last write of a device, and what became of it. */
export type LastWrite = readonly [by: string, n: number, outcome: WriteOutcome];

/** The last write of each of a player's devices, the device that wrote last at the end. */
export type TakenWrites = readonly LastWrite[];

/** The highest number a page gives a write; its device goes by another name after it. */
export const MAX_WRITE_NUMBER = 9_999_999;
/** How many devices of a player are remembered. */
export const MAX_WRITERS = 64;
/** A device's name for its writes: eight hexadecimal digits. */
const WRITER = /^[0-9a-f]{8}$/;
const BASE = /^[0-9a-z]{1,8}~0$/;

const FINAL: readonly unknown[] = ['taken', 'refused', 'both'];
const isFinal = (value: unknown): value is WriteOutcome => FINAL.includes(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= MAX_WRITE_NUMBER;
export const isWriter = (value: unknown): value is string => typeof value === 'string' && WRITER.test(value);

/** The stamp a page gave a write, or null for one that has none. */
export function writeStamp(body: Readonly<Record<string, unknown>>): WriteStamp | null {
  const { by, n } = body;
  const on = madeOn(body);
  return isWriter(by) && isNumber(n) ? { by, n, ...(on !== undefined && { on }) } : null;
}

/** What a write says it was made on (`WriteStamp.on`), with a number or without one. */
export const madeOn = ({ on }: Readonly<Record<string, unknown>>): string | undefined => (typeof on === 'string' && BASE.test(on) ? on : undefined);

/** The last write of the device `by`; undefined for none. */
export const lastWriteOf = (taken: TakenWrites, by: string): LastWrite | undefined => taken.find(([writer]) => writer === by);

/** The last writes once `write` was looked at; one from before the last changes nothing, and the devices that wrote longest ago are forgotten. */
export function withWrite(taken: TakenWrites, write: LastWrite): TakenWrites {
  const [by, n] = write;
  const last = lastWriteOf(taken, by);
  return last !== undefined && last[1] >= n ? taken : [...taken.filter((held) => held !== last), write].slice(-MAX_WRITERS);
}

/** The last writes as the page, or the GM's file, reads them; an entry that does not read is left out. */
export function parseTakenWrites(value: unknown): TakenWrites {
  if (!Array.isArray(value)) return [];
  return (value as readonly unknown[]).reduce<TakenWrites>((read, entry) => {
    const [by, n, outcome] = Array.isArray(entry) ? (entry as readonly unknown[]) : [];
    return isWriter(by) && isNumber(n) && isFinal(outcome) ? withWrite(read, [by, n, outcome]) : read;
  }, []);
}

/** The GM's answer to a stamped write as the page reads it, or null for anything malformed. */
export function parseBookTaken({ by, n, outcome }: Record<string, unknown>): BookTaken | null {
  return isWriter(by) && isNumber(n) && (isFinal(outcome) || outcome === 'later') ? { t: 'book-taken', by, n, outcome } : null;
}
