import type { NoteLinks, SaveBookRequest } from '../../protocol/index.ts';
import type { LinkedNoteMessage } from '../book/NoteLinks.ts';
import { every, type Timers } from '../companionTimers.ts';
import type { BookAnswer } from './bookRoutes.ts';
import { savedBookOf, type BuiltBook } from './savedBookOf.ts';

/** How often every player's book is looked at for a change. */
export const SAVE_LOOK_MS = 10_000;
/** How long a change is gathered before it is saved: with a look every `SAVE_LOOK_MS`, a book is saved within 30 s of a change. */
export const SAVE_GATHER_MS = 20_000;
/** The least time between two saves of one player's book. */
export const SAVE_EVERY_MS = 60_000;
/** How long the end of a table waits for its books to be saved. */
export const SAVE_END_MS = 5_000;

/** How long the end of a table reads the notes not read since they changed; the rest of `SAVE_END_MS` is the sending's. */
export const SAVE_READ_MS = 3_000;

export interface SavedBooksPorts extends Timers {
  /** The campaign's players, at the table or not. */
  players(): readonly string[];
  /** What of a player's book is known at once; undefined while some of it is read. */
  build(player: string): BuiltBook | undefined;
  /** The notes a book's links lead to (`NoteLinks.reachable`); a note not read already is read only while `goOn` holds, and left out after. */
  notes(links: NoteLinks, goOn: () => boolean): Promise<readonly LinkedNoteMessage[]>;
  /** The changes of the notes links lead to, counted: a book is read anew where it was read before the last. */
  noteChanges(): number;
  save(player: string, body: SaveBookRequest): Promise<BookAnswer>;
}

/** What is known of one player's saved book. */
interface Kept {
  /** What a look last saw of the book, and the count of note changes then. */
  looked?: string;
  noted: number;
  /** The changes looks saw, counted, and how many of them the server holds; `since`: when the first it does not hold was seen. */
  seen: number;
  saved: number;
  since: number;
  /** When it was last sent to be saved, and the text the server took last. */
  sentAt: number;
  text?: string;
  /** The save under way, which a new one waits for: one at a time. */
  run: Promise<void> | null;
}

/**
 * Every player's book saved on the table server while the table runs, so they can read it with no table
 * open: a book that changed is saved within 30 s, at most once a minute, and nothing goes where nothing
 * changed against what the server took last. A player who leaves has theirs saved at once, and as the table
 * ends every book that changed is saved of what is known then. A player's saves go one at a time, each
 * settling the changes it was begun after; stopping, or a player leaving the campaign, ends one before it
 * sends. A save that fails is tried again with the next; a server that never takes one (an older one) ends
 * saving for this table without a word.
 */
export class SavedBooks {
  private readonly books = new Map<string, Kept>();
  private stopLook: (() => void) | null = null;
  /** Counts the stops: a save begun before the last ends before it sends, unless it is one of the end's. */
  private stops = 0;
  /** The server took none and never will: nothing more is sent. */
  private refused = false;

  constructor(private readonly ports: SavedBooksPorts) {}

  start(): void {
    this.stopLook ??= every(this.ports, SAVE_LOOK_MS, () => this.look());
  }

  stop(): void {
    this.stopLook?.();
    this.stopLook = null;
    this.stops += 1;
  }

  /** A player left the table: their book is saved at once, where it changed. */
  playerLeft(player: string): void {
    void this.save(player);
  }

  /**
   * Saves every book that changed, of what is known now, after the save under way of its player. Notes not
   * read since they changed are read for `SAVE_READ_MS`, and those still not read then are left out: resolves
   * once the server answered each, or after `SAVE_END_MS`; null where no book is saved.
   */
  saveAll(): Promise<void> | null {
    this.stops += 1;
    const until = this.ports.now() + SAVE_READ_MS;
    const goOn = (): boolean => this.ports.now() < until;
    const runs = this.ports.players().filter((player) => this.saving(player)).map((player) => this.save(player, goOn));
    if (runs.length === 0) return null;
    return Promise.race([Promise.all(runs).then(() => undefined), new Promise<void>((resolve) => this.ports.setTimer(resolve, SAVE_END_MS))]);
  }

  private look(): void {
    const now = this.ports.now();
    const changes = this.ports.noteChanges();
    for (const player of this.ports.players()) {
      const built = this.ports.build(player);
      if (built === undefined) continue;
      const kept = this.kept(player);
      const looked = JSON.stringify(built);
      if (looked !== kept.looked || changes !== kept.noted) {
        kept.looked = looked;
        kept.noted = changes;
        if (kept.seen === kept.saved) kept.since = now;
        kept.seen += 1;
      }
      if (kept.seen > kept.saved && kept.run === null && now - kept.since >= SAVE_GATHER_MS && now - kept.sentAt >= SAVE_EVERY_MS) void this.save(player);
    }
  }

  /**
   * Saves a player's book once the save under way is done, with the notes its links lead to. `final` for one
   * of the end's, which reads notes while it holds and sends once the table stopped, the campaign with it.
   */
  private save(player: string, final?: () => boolean): Promise<void> {
    const kept = this.kept(player);
    const before = kept.run;
    const stops = this.stops;
    const goOn = final ?? ((): boolean => stops === this.stops && this.saving(player));
    const sends = (): boolean => (final === undefined ? goOn() : !this.refused);
    // The end's saves are of the books as they are now, also behind a save under way: the table and its campaign stop next.
    const last = final && this.ports.build(player);
    const go = async (): Promise<void> => {
      const seen = kept.seen;
      const built = final === undefined && sends() ? this.ports.build(player) : last;
      if (built === undefined) return;
      const notes = await this.ports.notes(built.links, goOn);
      const saved = sends() ? savedBookOf(built, notes) : null;
      if (saved === null) return;
      if (saved.text !== kept.text) {
        kept.sentAt = this.ports.now();
        const answer = await this.ports.save(player, { book: saved.book });
        if (answer === 'never') {
          this.refused = true;
          this.stop();
        }
        if (answer !== 'taken') return;
        kept.text = saved.text;
      }
      kept.saved = Math.max(kept.saved, seen);
    };
    const run = before === null ? go() : before.then(go);
    kept.run = run;
    void run.finally(() => {
      if (kept.run === run) kept.run = null;
    });
    return run;
  }

  /** Whether a player's book is saved: they are a player of the campaign, and the server takes books. */
  private saving(player: string): boolean {
    return !this.refused && this.ports.players().includes(player);
  }

  private kept(player: string): Kept {
    let kept = this.books.get(player);
    if (kept === undefined) {
      kept = { noted: -1, seen: 0, saved: 0, since: 0, sentAt: -Infinity, run: null };
      this.books.set(player, kept);
    }
    return kept;
  }
}
