import { lastWriteOf, withWrite, writeStamp, type GmMessage, type TakenOutcome, type WriteStamp } from '../../protocol/index.ts';
import type { BookShelf } from './BookShelf.ts';
import { ownBookOf } from './playerWritings.ts';

/** What a player may write into their book: a burst of `BOOK_BURST` edits, then `BOOK_WRITES_PER_SECOND`. */
export const BOOK_BURST = 30;
export const BOOK_WRITES_PER_SECOND = 2;

type Body = Record<string, unknown>;

export interface PlayerWritesPorts {
  send(body: GmMessage, to: string): void;
  /** Whether the player is within their rate; counts the write. */
  take(player: string): boolean;
  /** Writes it; `done` hears what became of it, at once or later. `mayWrite`: whether the player may write now, where that is known. */
  write(from: string, body: Body, done: (outcome: TakenOutcome) => void, mayWrite?: boolean): void;
  /** The player is owed their whole book. */
  owe(player: string): void;
}

/**
 * What players write into their books, as it comes in: within their rate, and kept until the quests and
 * characters it is checked against are read. A page that stamps its writes is told what became of each,
 * and whoever's write was not made is owed their whole book. The stamped writes of a device are made one
 * after the other, and the last with what became of it is kept in the player's own book, so it is on disk
 * with what it wrote: one that comes again is answered as it was, and not done twice. What waited on the
 * server for a player is made the same way (`waiting`): a page gives those writes another device's name than what it
 * sends from the table, and sends nothing from there about a thing that still waits, so neither passes the other.
 */
export class PlayerWrites {
  /** The writes that came before the first pass (a page sends what waited as soon as it reaches the GM); null from then on. */
  private early: { readonly from: string; readonly body: Body }[] | null = [];
  /** What waits for the first pass. */
  private readonly whenRead: (() => void)[] = [];
  /** By player, the highest number of a write that waited on the server and is settled (`WaitingAnswer.made`). */
  private readonly made = new Map<string, number>();
  /** The number of the write under way of each device, as one into a character's note. */
  private readonly underWay = new Map<string, number>();

  constructor(private readonly ports: PlayerWritesPorts, private readonly shelf: BookShelf) {}

  receive(from: string, body: Body): void {
    const stamp = writeStamp(body);
    if (!this.ports.take(from)) return this.tell(from, stamp, stamp === null ? 'refused' : 'later');
    if (this.early === null) this.write(from, body, (outcome) => this.tell(from, stamp, outcome));
    else this.early.push({ from, body });
  }

  /** Whether writes wait for the first pass. */
  waits(): boolean {
    return this.early !== null && this.early.length > 0;
  }

  /** Calls `run` once what writes are checked against is read. */
  whenReady(run: () => void): void {
    if (this.early === null) run();
    else this.whenRead.push(run);
  }

  /** What they are checked against is read: they are written. Their players were there when they arrived and their page may have let go of them, so leaving since loses nothing. */
  ready(isKnown: (player: string) => boolean): void {
    const early = this.early ?? [];
    this.early = null;
    for (const { from, body } of early) this.write(from, body, (outcome) => this.tell(from, writeStamp(body), outcome), isKnown(from));
    for (const run of this.whenRead.splice(0)) run();
  }

  /**
   * A write that waited on the server for `from`, a player of the campaign at the table or not: made at once as one of
   * theirs over the socket would be, and `done` hears what became of it, never their page. One the same device has under way is made later.
   */
  waiting(from: string, body: Body, done: (outcome: TakenOutcome) => void): void {
    this.write(from, body, (outcome) => {
      done(outcome);
      if (outcome === 'refused' || outcome === 'both') this.ports.owe(from);
    }, true, true);
  }

  /** The books hold what waited on the server for `player` up to the number `made`: true where that is more than before. */
  settledTo(player: string, made: number): boolean {
    if (made <= (this.madeOf(player) ?? 0)) return false;
    this.made.set(player, made);
    return true;
  }

  /** How far the books hold what waited on the server for `player` (`settledTo`); undefined where nothing ever did. */
  madeOf(player: string): number | undefined {
    return this.made.get(player);
  }

  private write(from: string, body: Body, told: (outcome: TakenOutcome) => void, mayWrite?: boolean, waited = false): void {
    const stamp = writeStamp(body);
    const device = `${from} ${stamp?.by}`;
    if (stamp !== null) {
      const [, last = 0, became = 'taken'] = lastWriteOf(this.shelf.of(ownBookOf(from)).taken ?? [], stamp.by) ?? [];
      if (last >= stamp.n) return told(last === stamp.n ? became : 'taken');
      const now = this.underWay.get(device);
      // Its answer comes once, however often it does.
      if (now === stamp.n && !waited) return;
      if (now !== undefined) return told('later');
      this.underWay.set(device, stamp.n);
    }
    let answered = false;
    const done = (outcome: TakenOutcome): void => {
      if (answered) return;
      answered = true;
      if (stamp !== null) {
        this.underWay.delete(device);
        if (outcome !== 'later') this.remember(from, [stamp.by, stamp.n, outcome]);
      }
      told(outcome);
    };
    try {
      this.ports.write(from, body, done, mayWrite);
    } catch (error) {
      // Its page would wait for an answer, and everything after it with it.
      console.error('[Atlas] A player\'s write into their book failed:', error);
      done('refused');
    }
  }

  private remember(from: string, write: Parameters<typeof withWrite>[1]): void {
    const book = this.shelf.of(ownBookOf(from));
    this.shelf.keep(ownBookOf(from), { ...book, taken: withWrite(book.taken ?? [], write) });
  }

  /** Answers a stamped write, before the whole book that shows what the GM holds in the place of one not made. */
  private tell(from: string, stamp: WriteStamp | null, outcome: TakenOutcome): void {
    if (stamp !== null) this.ports.send({ t: 'book-taken', by: stamp.by, n: stamp.n, outcome }, from);
    if (outcome === 'refused' || outcome === 'both') this.ports.owe(from);
  }
}
