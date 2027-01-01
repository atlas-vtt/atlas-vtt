import type { NoteLinks, SavedBook } from '../../protocol/index.ts';
import type { ReadSpan } from '../book/linkedNoteReads.ts';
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
/** How long a table the GM stops runs on for its players' books to be saved, at most: then it ends, whatever is not answered. */
export const SAVE_END_MS = 5_000;
/** How much of `SAVE_END_MS` notes are read, and an older save's answer waited for; the rest is the sending's. */
export const SAVE_READ_MS = 3_000;
/** How often the books are looked at for a change while a table is stopping. */
const SETTLE_LOOK_MS = 100;

export interface SavedBooksPorts extends Timers {
  /** The campaign's players, at the table or not. */
  players(): readonly string[];
  /** What of a player's book is known at once; undefined while some of it is read. */
  build(player: string): BuiltBook | undefined;
  /** The notes a book's links lead to (`NoteLinks.reachable`), each read within `span`. */
  notes(links: NoteLinks, span: ReadSpan): Promise<readonly LinkedNoteMessage[]>;
  /** The changes of the notes links lead to, counted: a book is read anew where it was read before the last. */
  noteChanges(): number;
  /** Sends a player's book to be saved for the running table. */
  save(player: string, book: SavedBook, characterTag?: string): Promise<BookAnswer>;
}

/** What is known of one player's saved book. */
interface Kept {
  /** What a look last saw of the book, and the count of note changes then. */
  looked?: string;
  noted: number;
  /** The changes looks saw, counted, and how many of them the server holds; `since`: when the first it does not hold was seen. */
  seen: number;
  /** Of those seen, how many the last save began after. */
  tried: number;
  saved: number;
  since: number;
  /** When it was last sent to be saved, and the text the server took last. */
  sentAt: number;
  text?: string;
  characterTag?: string | undefined;
  /** The newest save begun, which alone may send; null while none is under way. */
  newest: object | null;
  /** The answer the last book sent waits for: the next is sent only once it came, so none lands before one sent earlier. */
  answer: Promise<BookAnswer> | null;
}

/** A span that reads no note and waits for none: what is not read already is left out. */
const NO_READS = { open: (): boolean => false, closed: Promise.resolve() };

/**
 * Every player's book saved on the table server while the table runs, so they can read it with no table
 * open: a book that changed is saved within 30 s, at most once a minute, and nothing goes where nothing
 * changed against what the server took last. A player who leaves has theirs saved at once. As the GM
 * stops the table, which runs on until then, every book that changed is saved (`end`); as Obsidian goes,
 * only what needs no wait (`close`). A player's saves go one at a time: a newer one makes an older one
 * still reading send nothing, and is sent only once the server answered the one before. A save that fails
 * is tried again with the next; a server that never takes one (an older one, or a table that is over
 * there) ends saving for this table without a word.
 */
export class SavedBooks {
  private readonly books = new Map<string, Kept>();
  private stopLook: (() => void) | null = null;
  /** Following changes while the table runs, saving the last ones as it is stopped, or nothing more. */
  private phase: 'on' | 'ending' | 'over' = 'on';

  constructor(private readonly ports: SavedBooksPorts) {}

  start(): void {
    if (this.phase === 'on') this.stopLook ??= every(this.ports, SAVE_LOOK_MS, () => this.look());
  }

  /** Nothing more is begun or sent: a save under way ends before it sends. */
  stop(): void {
    this.stopLook?.();
    this.stopLook = null;
    if (this.phase === 'over') return;
    this.phase = 'over';
    for (const kept of this.books.values()) kept.newest = null;
  }

  /** A player left the table: their book is saved at once, where it changed. */
  playerLeft(player: string): void {
    if (this.phase === 'on') void this.save(player);
  }

  /** A player was removed from the campaign: what is under way of their book sends nothing, and it is saved no more. */
  playerRemoved(player: string): void {
    const kept = this.books.get(player);
    if (kept !== undefined) kept.newest = null;
  }

  /**
   * The table is stopped and runs on, whole, until this settles: every book that changed, before or until
   * then, is saved of what it holds, with the notes read within `SAVE_READ_MS` (those not read by then left out), a
   * player's saves one after the other. Settles once each was answered, or `SAVE_END_MS`
   * after, and nothing is sent after; null where no book changed.
   */
  end(writing?: Promise<void>): Promise<void> | null {
    const due = this.phase === 'on' ? this.due() : [];
    this.stop();
    if (due.length === 0 && !writing) return null;
    this.phase = 'ending';
    const until = this.ports.now() + SAVE_READ_MS;
    const limit = { open: (): boolean => this.ports.now() < until, closed: this.after(SAVE_READ_MS) };
    return Promise.race([this.settle(due, limit, writing), this.after(SAVE_END_MS)]).then(() => this.stop());
  }

  /**
   * Saves the books of `due`, and any that changes until the last of these saves is done, since the table still
   * takes what players write: each by itself, so one that waits for a note or an answer holds up no other.
   */
  private async settle(due: readonly string[], limit: Pick<ReadSpan, 'open' | 'closed'>, writing?: Promise<void>): Promise<void> {
    const saves = new Set<Promise<void>>();
    if (writing) {
      const waiting = writing.finally(() => saves.delete(waiting));
      saves.add(waiting);
    }
    for (let players = due; ; players = this.due().filter((player) => this.kept(player).seen > this.kept(player).tried)) {
      for (const player of players) {
        const save: Promise<void> = this.save(player, limit).catch(() => undefined).then(() => void saves.delete(save));
        saves.add(save);
      }
      if (saves.size === 0) return;
      await Promise.race([...saves, this.after(SETTLE_LOOK_MS)]);
      if (this.phase !== 'ending') return;
    }
  }

  /**
   * Obsidian goes, and nothing can be waited for: a book that changed is sent whole where it needs no note
   * read and no answer of its player is awaited; every other stays as last saved. Nothing more is begun.
   */
  close(): void {
    const due = this.phase === 'on' ? this.due() : [];
    this.stop();
    for (const player of due) if (this.kept(player).answer === null) void this.save(player, NO_READS, true);
  }

  private look(): void {
    const now = this.ports.now();
    for (const player of this.due()) {
      const kept = this.kept(player);
      if (kept.newest === null && now - kept.since >= SAVE_GATHER_MS && now - kept.sentAt >= SAVE_EVERY_MS) void this.save(player);
    }
  }

  /** Counts every change of a book since the last look, and gives the players whose books hold one the server does not, or are saved now. */
  private due(): string[] {
    const now = this.ports.now();
    const changes = this.ports.noteChanges();
    return this.ports.players().filter((player) => {
      const built = this.ports.build(player);
      if (built === undefined) return false;
      const kept = this.kept(player);
      const looked = JSON.stringify(built);
      if (looked !== kept.looked || changes !== kept.noted) {
        kept.looked = looked;
        kept.noted = changes;
        if (kept.seen === kept.saved) kept.since = now;
        kept.seen += 1;
      }
      return kept.seen > kept.saved || kept.newest !== null;
    });
  }

  /**
   * Saves a player's book as it is now, with the notes its links lead to, read while this is the newest save
   * of the player and within `limit`; `whole`: only where none was left out. It settles the changes seen
   * before it began.
   */
  private async save(player: string, limit?: Pick<ReadSpan, 'open' | 'closed'>, whole = false): Promise<void> {
    const kept = this.kept(player);
    const mine = {};
    kept.newest = mine;
    const current = (): boolean => kept.newest === mine;
    const span: ReadSpan = { open: () => current() && (limit?.open() ?? true), ...(limit?.closed && { closed: limit.closed }), missed: 0 };
    try {
      const { seen } = kept;
      kept.tried = seen;
      const built = this.ports.build(player);
      if (built === undefined) return;
      const notes = await this.ports.notes(built.links, span);
      // One at a time a player, however long the answer takes: once the table's end is over this save is no longer the newest, and sends nothing.
      if (kept.answer !== null) await kept.answer;
      const saved = current() && !(whole && span.missed > 0) ? savedBookOf(built, notes) : null;
      if (saved === null) return;
      if (saved.text !== kept.text || built.characterTag !== kept.characterTag) {
        kept.sentAt = this.ports.now();
        const answer = this.ports.save(player, saved.book, built.characterTag);
        kept.answer = answer;
        const got = await answer;
        if (kept.answer === answer) kept.answer = null;
        if (got === 'never') this.stop();
        if (got !== 'taken') return;
        kept.text = saved.text;
        kept.characterTag = built.characterTag;
      }
      kept.saved = Math.max(kept.saved, seen);
    } finally {
      if (kept.newest === mine) kept.newest = null;
    }
  }

  /** Settles `ms` from now. */
  private after(ms: number): Promise<void> {
    return new Promise((resolve) => this.ports.setTimer(resolve, ms));
  }

  private kept(player: string): Kept {
    let kept = this.books.get(player);
    if (kept === undefined) {
      kept = { noted: -1, seen: 0, tried: 0, saved: 0, since: 0, sentAt: -Infinity, newest: null, answer: null };
      this.books.set(player, kept);
    }
    return kept;
  }
}
