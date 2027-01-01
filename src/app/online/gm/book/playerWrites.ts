import { isPartyMoveType, lastWriteOf, withWrite, writeStamp, type GmMessage, type StampedEdit, type TakenOutcome, type WriteStamp } from '../../protocol/index.ts';
import type { BookShelf } from './BookShelf.ts';
import { ownBookOf } from './playerWritings.ts';

type Body = Record<string, unknown>;

export interface PlayerWritesPorts {
  send(body: GmMessage, to: string): void;
  /** The name the connected page writes by in the list. */
  list(player: string): string | undefined;
  /** Whether the player is within their rate; counts the write. */
  take(player: string): boolean;
  /** Writes it; `done` hears what became of it, at once or later. `mayWrite`: whether the player may write now, where that is known. */
  write(from: string, body: Body, done: (outcome: TakenOutcome) => void, mayWrite?: boolean | 'waiting'): void;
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
  /** The number of the write under way of each device, as one into a character's note. */
  private readonly underWay = new Map<string, number>();

  constructor(private readonly ports: PlayerWritesPorts, private readonly shelf: BookShelf) {}

  receive(from: string, body: Body): void {
    const stamp = writeStamp(body);
    if (this.ports.take(from)) {
      if (this.early === null) this.write(from, body);
      else this.early.push({ from, body });
    } else this.tell(from, stamp, stamp === null ? 'refused' : 'later');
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
    for (const { from, body } of early) this.write(from, body, isKnown(from));
    for (const run of this.whenRead.splice(0)) run();
  }

  /** The page hears the answer before the bag, sheet or statblock that holds the change. */
  waiting(from: string, edit: StampedEdit, done: (outcome: TakenOutcome) => void): void {
    if (!this.shelf.keeps(ownBookOf(from))) return done('later');
    this.write(from, edit, 'waiting', done);
  }

  private write(from: string, body: Body, mayWrite?: boolean | 'waiting', waited?: (outcome: TakenOutcome) => void): void {
    const stamp = writeStamp(body);
    const told = (outcome: TakenOutcome): void => {
      if (!waited || outcome !== 'later') this.tell(from, stamp, outcome);
      // A page knows only its own list writes. The character is updated just after the answer.
      if (waited && outcome === 'taken' && stamp?.by !== this.ports.list(from)) queueMicrotask(() => this.ports.owe(from));
      waited?.(outcome);
    };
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
      if (waited && (isPartyMoveType(body.t) || body.t === 'book-party-add' || body.t === 'book-rest')) return done('refused');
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
