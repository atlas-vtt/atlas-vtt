import type { NoteLinks, SaveBookRequest } from '../../protocol/index.ts';
import type { LinkedNoteMessage } from '../book/NoteLinks.ts';
import { every, type Timers } from '../companionTimers.ts';
import type { BookAnswer } from './bookRoutes.ts';
import { notesStillReached, savedBookOf, type BuiltBook } from './savedBookOf.ts';

/** How often every player's book is looked at for a change. */
export const SAVE_LOOK_MS = 10_000;
/** How long a change is gathered before it is saved: with a look every `SAVE_LOOK_MS`, a book is saved within 30 s of a change. */
export const SAVE_GATHER_MS = 20_000;
/** The least time between two saves of one player's book. */
export const SAVE_EVERY_MS = 60_000;
/** How long the end of a table waits for its books to be saved. */
export const SAVE_END_MS = 5_000;

export interface SavedBooksPorts extends Timers {
  /** The campaign's players, at the table or not. */
  players(): readonly string[];
  /** What of a player's book is known at once; undefined while some of it is read. */
  build(player: string): BuiltBook | undefined;
  /** The notes a book's links lead to (`NoteLinks.reachable`). */
  notes(links: NoteLinks): Promise<readonly LinkedNoteMessage[]>;
  /** The changes of the notes links lead to, counted: a book is read anew where it was read before the last. */
  noteChanges(): number;
  save(player: string, body: SaveBookRequest): Promise<BookAnswer>;
}

/** What is known of one player's saved book. */
interface Kept {
  /** What a look last saw of the book, and the count of note changes then. */
  looked?: string;
  noted: number;
  /** When a change was first seen that is not saved yet; null for none. */
  since: number | null;
  /** When it was last sent to be saved. */
  sentAt: number;
  /** What the server took last, and the notes it held. */
  text?: string;
  notes: readonly LinkedNoteMessage[];
  saving: boolean;
}

/**
 * Every player's book saved on the table server while the table runs, so they can read it with no table
 * open: a book that changed is saved within 30 s, at most once a minute, and nothing goes where nothing
 * changed against what the server took last. A player who leaves has theirs saved at once, and as the table
 * ends every book that changed is saved of what is known then. A save that fails is tried again with the
 * next; a server that never takes one (an older one) ends saving for this table without a word.
 */
export class SavedBooks {
  private readonly books = new Map<string, Kept>();
  private stopLook: (() => void) | null = null;
  /** The server took none and never will: nothing more is sent. */
  private refused = false;

  constructor(private readonly ports: SavedBooksPorts) {}

  start(): void {
    this.stopLook ??= every(this.ports, SAVE_LOOK_MS, () => this.look());
  }

  stop(): void {
    this.stopLook?.();
    this.stopLook = null;
  }

  /** A player left the table: their book is saved at once, where it changed. */
  playerLeft(player: string): void {
    void this.save(player);
  }

  /**
   * Saves every book that changed, of what is known now, its notes as the book last saved held them where
   * its links still lead to them: resolves once the server answered each, or after `SAVE_END_MS`; null
   * where nothing was sent.
   */
  saveAll(): Promise<void> | null {
    const sends = this.ports.players().flatMap((player) => {
      const built = this.saving(player) ? this.ports.build(player) : undefined;
      return built === undefined ? [] : this.send(player, built, notesStillReached(built.links, this.kept(player).notes)) ?? [];
    });
    if (sends.length === 0) return null;
    return Promise.race([Promise.all(sends).then(() => undefined), new Promise<void>((resolve) => this.ports.setTimer(resolve, SAVE_END_MS))]);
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
        kept.since ??= now;
      }
      if (kept.since !== null && now - kept.since >= SAVE_GATHER_MS && now - kept.sentAt >= SAVE_EVERY_MS) void this.save(player);
    }
  }

  /** Saves a player's book with the notes its links lead to, read anew where they changed. */
  private async save(player: string): Promise<void> {
    const kept = this.kept(player);
    const built = this.saving(player) && !kept.saving ? this.ports.build(player) : undefined;
    if (built === undefined) return;
    kept.saving = true;
    try {
      await this.send(player, built, await this.ports.notes(built.links));
    } finally {
      kept.saving = false;
    }
  }

  /** Sends a player's book where it differs from what the server took last; null where nothing goes. */
  private send(player: string, built: BuiltBook, notes: readonly LinkedNoteMessage[]): Promise<void> | null {
    const kept = this.kept(player);
    const since = kept.since;
    const saved = savedBookOf(built, notes);
    if (saved === null || saved.text === kept.text) {
      if (saved !== null) kept.since = null;
      return null;
    }
    kept.sentAt = this.ports.now();
    return this.ports.save(player, { book: saved.book }).then((answer) => {
      // A player the campaign no longer has is one the server forgot: that ends nothing.
      if (answer === 'never' && this.ports.players().includes(player)) {
        this.refused = true;
        this.stop();
      }
      if (answer !== 'taken') return;
      kept.text = saved.text;
      kept.notes = saved.notes;
      if (kept.since === since) kept.since = null;
    });
  }

  /** Whether a player's book is saved: they are a player of the campaign, and the server takes books. */
  private saving(player: string): boolean {
    return !this.refused && this.ports.players().includes(player);
  }

  private kept(player: string): Kept {
    let kept = this.books.get(player);
    if (kept === undefined) {
      kept = { noted: -1, since: null, sentAt: -Infinity, notes: [], saving: false };
      this.books.set(player, kept);
    }
    return kept;
  }
}
