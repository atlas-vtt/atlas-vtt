import { takenUpTo, withTaken, writeStamp, type GmMessage, type TakenOutcome, type WriteStamp } from '../../protocol/index.ts';
import type { BookShelf } from './BookShelf.ts';
import { ownBookOf } from './playerWritings.ts';

type Body = Record<string, unknown>;

export interface PlayerWritesPorts {
  send(body: GmMessage, to: string): void;
  /** Whether the player is within their rate; counts the write. */
  take(player: string): boolean;
  /** Writes it: false where it is refused at once, else `done` hears once whether it was written. `mayWrite`: whether the player may write now, where that is known. */
  write(from: string, body: Body, done: (taken: boolean) => void, mayWrite?: boolean): boolean;
  /** The player is owed their whole book. */
  owe(player: string): void;
}

/**
 * What players write into their books, as it comes in: within their rate, and kept until the quests and
 * characters it is checked against are read. A page that stamps its writes is told what became of each,
 * once that is known, and keeps one that came too fast to send it again; whoever's write is refused is
 * owed their whole book. The last write taken from each of a player's devices is kept in the player's own
 * book, so it is on disk with what it wrote: a write that comes again is answered and not done twice.
 */
export class PlayerWrites {
  /** The writes that came before the first pass (a page sends what waited as soon as it reaches the GM); null from then on. */
  private early: { readonly from: string; readonly body: Body }[] | null = [];
  /** The stamped writes not answered yet, as one into a character's note: their answer comes once, however often they do. */
  private readonly underWay = new Set<string>();

  constructor(private readonly ports: PlayerWritesPorts, private readonly shelf: BookShelf) {}

  receive(from: string, body: Body): void {
    const stamp = writeStamp(body);
    if (this.ports.take(from)) {
      if (this.early === null) this.write(from, body);
      else this.early.push({ from, body });
    } else if (stamp === null) this.ports.owe(from);
    else this.answer(from, stamp, 'later');
  }

  /** Whether writes wait for the first pass. */
  waits(): boolean {
    return this.early !== null && this.early.length > 0;
  }

  /** What they are checked against is read: they are written. Their players were there when they arrived and their page may have let go of them, so leaving since loses nothing. */
  ready(isKnown: (player: string) => boolean): void {
    const early = this.early ?? [];
    this.early = null;
    for (const { from, body } of early) this.write(from, body, isKnown(from));
  }

  private write(from: string, body: Body, mayWrite?: boolean): void {
    const stamp = writeStamp(body);
    if (stamp?.by != null && takenUpTo(this.shelf.of(ownBookOf(from)).taken ?? [], stamp.by) >= stamp.n) return this.answer(from, stamp, 'taken');
    const key = JSON.stringify([from, stamp]);
    if (this.underWay.has(key)) return;
    if (stamp !== null) this.underWay.add(key);
    const done = (taken: boolean): void => {
      this.underWay.delete(key);
      if (stamp === null) return;
      if (taken) this.remember(from, stamp);
      this.answer(from, stamp, taken ? 'taken' : 'refused');
    };
    if (this.tryWrite(from, body, done, mayWrite)) return;
    this.ports.owe(from);
    done(false);
  }

  /** A write that fails is refused: its page would wait for an answer, and everything after it with it. */
  private tryWrite(from: string, body: Body, done: (taken: boolean) => void, mayWrite?: boolean): boolean {
    try {
      return this.ports.write(from, body, done, mayWrite);
    } catch (error) {
      console.error('[Atlas] A player\'s write into their book failed:', error);
      return false;
    }
  }

  private remember(from: string, { by, n }: WriteStamp): void {
    if (by === null) return;
    const book = this.shelf.of(ownBookOf(from));
    this.shelf.keep(ownBookOf(from), { ...book, taken: withTaken(book.taken ?? [], by, n) });
  }

  private answer(from: string, { n, by }: WriteStamp, outcome: TakenOutcome): void {
    this.ports.send({ t: 'book-taken', n, ...(by !== null && { by }), outcome }, from);
  }
}
