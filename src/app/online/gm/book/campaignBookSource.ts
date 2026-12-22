import type { CampaignBooks } from '../../../campaigns/players/CampaignBooks';
import { isBookKey, withBook } from '../../../campaigns/players/booksFile';
import { companionTimers, type Timers } from '../companionTimers.ts';
import type { BookSource } from './BookShelf.ts';
import { EMPTY_BOOK, type StoredBook } from './bookStore.ts';

/** How long a character's book waits after its first change before the campaign's file is written: every note typed would write it otherwise. */
export const BOOK_WRITE_MS = 2_000;

/** A source that is written down at some point, and so has changes waiting. */
export interface FlushableBookSource extends BookSource {
  /** Writes every change that still waits. */
  flush(): void;
}

/** A book that changed, as it was and as it is; `byGm`: in Obsidian, by hand, not through the running table. */
export interface BookChange {
  readonly characterId: string;
  readonly before: StoredBook;
  readonly after: StoredBook;
  readonly byGm: boolean;
}

/**
 * The books of one campaign, kept in its books file. A change is taken in at once for reading and
 * written `BOOK_WRITE_MS` after the first change that waits, all of them in one write, so what went from one
 * book to another is never on disk twice or not at all. Only the changed characters' entries are
 * touched, so the books another device wrote stay.
 */
export class CampaignBookSource implements FlushableBookSource {
  private readonly pending = new Map<string, StoredBook>();
  private readonly listeners = new Set<(change: BookChange) => void>();
  private timer: { readonly on: Timers; readonly id: number } | null = null;

  constructor(
    private readonly books: CampaignBooks,
    private readonly campaignId: string,
    private readonly timers: () => Timers = companionTimers,
  ) {}

  read(characterId: string): StoredBook | undefined {
    return this.pending.get(characterId) ?? this.books.of(this.campaignId, characterId);
  }

  write(characterId: string, book: StoredBook): boolean {
    return this.take(characterId, book, false);
  }

  /**
   * The GM's own edit of a book, written at once: made on the book as it is now, a running table's
   * changes included. False where `change` answers null or the campaign keeps no books.
   */
  edit(characterId: string, change: (book: StoredBook) => StoredBook | null): boolean {
    const next = change(this.read(characterId) ?? EMPTY_BOOK);
    return next !== null && this.replace([[characterId, next]]);
  }

  /** The GM's edit of several books at once, written in one write; false where the campaign keeps no books. */
  replace(books: readonly (readonly [characterId: string, book: StoredBook])[]): boolean {
    if (!books.every(([characterId, book]) => this.take(characterId, book, true))) return false;
    this.flush();
    return true;
  }

  /** Calls `listener` after every change made here, before it is on disk; returns the way to stop. */
  onChange(listener: (change: BookChange) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  flush(): void {
    this.timer?.on.clearTimer(this.timer.id);
    this.timer = null;
    if (this.pending.size === 0) return;
    const waiting = [...this.pending];
    this.pending.clear();
    const written = this.books.change(this.campaignId, (stored) => waiting.reduce((file, [characterId, book]) => withBook(file, characterId, book), stored));
    if (!written) console.error('[Atlas] The characters\' books could not be written to the campaign.');
  }

  private take(characterId: string, book: StoredBook, byGm: boolean): boolean {
    if (!isBookKey(characterId) || !this.books.canChange(this.campaignId)) return false;
    const before = this.read(characterId) ?? EMPTY_BOOK;
    this.pending.set(characterId, book);
    if (!byGm && this.timer === null) {
      const on = this.timers();
      this.timer = { on, id: on.setTimer(() => this.flush(), BOOK_WRITE_MS) };
    }
    for (const listener of [...this.listeners]) listener({ characterId, before, after: book, byGm });
    return true;
  }
}

const sources = new WeakMap<CampaignBooks, Map<string, CampaignBookSource>>();

/** The books of `campaignId`, kept in its folder: one source for all who read or change them, so none writes over what another has just changed. */
export function campaignBookSource(books: CampaignBooks, campaignId: string): CampaignBookSource {
  const known = sources.get(books) ?? new Map<string, CampaignBookSource>();
  sources.set(books, known);
  const source = known.get(campaignId) ?? new CampaignBookSource(books, campaignId);
  known.set(campaignId, source);
  return source;
}

/**
 * The source the shelf of the GM's online play is made with: it keeps nothing while no campaign
 * is bound, so books stay in memory, and the campaign's books once one is.
 */
export class BoundBookSource implements FlushableBookSource {
  private bound: FlushableBookSource | null = null;
  private stopHearing: () => void = () => undefined;
  private readonly listeners = new Set<(change: BookChange) => void>();

  /** Keeps books in `source` from now on, or nowhere for null; what the last one still had to write is written first. */
  bind(source: (FlushableBookSource & Partial<Pick<CampaignBookSource, 'onChange'>>) | null): void {
    this.bound?.flush();
    this.stopHearing();
    this.bound = source;
    this.stopHearing = source?.onChange?.((change) => {
      for (const listener of [...this.listeners]) listener(change);
    }) ?? ((): void => undefined);
  }

  /** Calls `listener` after every change of a book of the campaign bound now; returns the way to stop. */
  onChange(listener: (change: BookChange) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  read(characterId: string): StoredBook | undefined {
    return this.bound?.read(characterId);
  }

  write(characterId: string, book: StoredBook): boolean {
    return this.bound?.write(characterId, book) ?? false;
  }

  flush(): void {
    this.bound?.flush();
  }
}
