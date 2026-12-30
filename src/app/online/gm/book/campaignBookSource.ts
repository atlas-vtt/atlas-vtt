import type { TFile } from 'obsidian';
import type { CampaignBooks } from '../../../campaigns/players/CampaignBooks';
import { BOOKS_FILE, bookIn, booksApart, isBookKey, withBook, type StoredBooks } from '../../../campaigns/players/booksFile';
import { companionTimers, type Timers } from '../companionTimers.ts';
import type { BookSource } from './BookShelf.ts';
import { EMPTY_BOOK, type StoredBook } from './bookStore.ts';
import { FileRetry } from './fileRetry.ts';
import { FilesFirst } from './filesFirst.ts';

/** How long a character's book waits after its first change before the campaign's file is written: every note typed would write it otherwise. */
export const BOOK_WRITE_MS = 2_000;

/** A source that is written down at some point, and so has changes waiting. */
export interface FlushableBookSource extends BookSource {
  /** Writes every change that still waits. */
  flush(): void;
}

/** A book that changed, as it was and as it is; `byGm`: by hand in Obsidian, here or on another device, not through the running table. */
export interface BookChange {
  readonly characterId: string;
  readonly before: StoredBook;
  readonly after: StoredBook;
  readonly byGm: boolean;
  /** Read from the campaign's file, as another device's change is: what is in it was not handed over just now. */
  readonly filed?: true;
}

/**
 * The books of one campaign, kept in its books file. A change is taken in at once for reading and
 * written `BOOK_WRITE_MS` after the first change that waits. Books that changed together are kept
 * together even when one has to wait for another file. Only the changed characters' entries are
 * touched, so the books another device wrote stay, and what it wrote into one is told as the GM's edit.
 */
export class CampaignBookSource implements FlushableBookSource {
  private readonly first: FilesFirst;
  private retry: FileRetry | null = null;
  private readonly writing = new Map<string, StoredBook>();
  private readonly pending = new Map<string, StoredBook>();
  private readonly listeners = new Set<(change: BookChange) => void>();
  private timer: { readonly on: Timers; readonly id: number } | null = null;
  /** The campaign's file as it was when it was last looked at; undefined for none. */
  private filed: StoredBooks | undefined;

  constructor(
    private readonly books: CampaignBooks,
    private readonly campaignId: string,
    private readonly timers: () => Timers = companionTimers,
  ) {
    this.first = new FilesFirst(timers, () => this.writeReady());
    this.filed = books.filed(campaignId);
    books.onChange(() => this.fileChanged());
  }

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
    if (!books.every(([characterId]) => this.keeps(characterId))) return false;
    for (const [characterId, book] of books) this.take(characterId, book, true);
    this.together(books.map(([key]) => key));
    this.flush();
    return true;
  }

  /** Calls `listener` after every change made here, before it is on disk; returns the way to stop. */
  onChange(listener: (change: BookChange) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  together(keys: readonly string[]): void {
    if (keys.some((key) => this.pending.has(key))) this.first.together(keys);
  }

  beforeSave(key: string, path: string, save: () => Promise<void>, file?: TFile): void {
    if (this.pending.has(key)) this.first.add(key, file ?? path, save);
  }

  flush(): void {
    this.timer?.on.clearTimer(this.timer.id);
    this.timer = null;
    this.first.flush();
    this.writeReady();
  }

  private writeReady(): void {
    if (this.retry?.paused()) return;
    const waiting = [...this.pending].filter(([key]) => !this.first.holdsBook(key));
    if (waiting.every(([key, book]) => this.writing.get(key) === book)) return;
    const savedTogether = this.first.savingBooks(waiting.map(([key]) => key));
    for (const [key, book] of waiting) this.writing.set(key, book);
    // A later save includes everything still on its way, so it can also repair a failed one.
    const saved = (ok: boolean): void => {
      for (const [key, book] of waiting) {
        if (this.writing.get(key) === book) this.writing.delete(key);
        if (ok && this.pending.get(key) === book) this.pending.delete(key);
      }
      if (!ok) {
        this.retry ??= new FileRetry(BOOKS_FILE, this.timers());
        return this.retry.failed(() => this.writeReady());
      }
      savedTogether();
      this.retry?.saved();
    };
    const change = (stored: StoredBooks): StoredBooks => waiting.reduce((file, [key, book]) => withBook(file, key, book), stored);
    if (!this.books.change(this.campaignId, change, saved)) saved(false);
  }

  async written(key: string): Promise<void> {
    this.flush();
    await this.first.saving(key);
    await this.books.flush();
    if (this.pending.has(key)) throw new Error('The campaign book could not be saved.');
  }

  keeps(characterId: string): boolean {
    return isBookKey(characterId) && this.books.canChange(this.campaignId);
  }

  private take(characterId: string, book: StoredBook, byGm: boolean): boolean {
    if (!this.keeps(characterId)) return false;
    const before = this.read(characterId) ?? EMPTY_BOOK;
    this.pending.set(characterId, book);
    if (!byGm && this.timer === null) {
      const on = this.timers();
      this.timer = { on, id: on.setTimer(() => this.flush(), BOOK_WRITE_MS) };
    }
    this.tell({ characterId, before, after: book, byGm });
    return true;
  }

  /** The campaign's file may hold other books, as when another device's change was delivered: each that reads otherwise is told. One that waits here is written over it. */
  private fileChanged(): void {
    const before = this.filed;
    this.filed = this.books.filed(this.campaignId);
    // The first reading of the file is no change of it.
    if (!this.books.isLoaded()) return;
    const bookOf = (stored: StoredBooks | undefined, characterId: string): StoredBook => (stored && bookIn(stored, characterId)) ?? EMPTY_BOOK;
    for (const characterId of booksApart(before, this.filed)) {
      if (this.pending.has(characterId)) continue;
      const [was, is] = [bookOf(before, characterId), bookOf(this.filed, characterId)];
      if (JSON.stringify(was) !== JSON.stringify(is)) this.tell({ characterId, before: was, after: is, byGm: true, filed: true });
    }
  }

  private tell(change: BookChange): void {
    for (const listener of [...this.listeners]) listener(change);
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

/** Hands the file every change of these books that still waits, in every campaign; `books.flush()` settles once they are on disk. */
export function flushBookSources(books: CampaignBooks): void {
  for (const source of sources.get(books)?.values() ?? []) source.flush();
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

  keeps(characterId: string): boolean {
    return this.bound !== null && (this.bound.keeps?.(characterId) ?? true);
  }

  together(keys: readonly string[]): void {
    this.bound?.together?.(keys);
  }

  beforeSave(key: string, path: string, save: () => Promise<void>, file?: TFile): void {
    this.bound?.beforeSave?.(key, path, save, file);
  }

  flush(): void {
    this.bound?.flush();
  }

  written(key: string): Promise<void> {
    return this.bound?.written?.(key) ?? Promise.resolve();
  }
}
