import type { TFile } from 'obsidian';
import type { BookChange } from './campaignBookSource.ts';
import { EMPTY_BOOK, isEmptyBook, type StoredBook } from './bookStore.ts';

/** What names a character whose token was placed from no library token: its book lives in memory only. */
export const UNPLACED_PREFIX = 'token:';

/** Where the books of a campaign are kept: a character's by its library token id, what a player wrote by `ownBookOf`. */
export interface BookSource {
  /** A character's book as it is kept; undefined for none. */
  read(characterId: string): StoredBook | undefined;
  /** Whether this source can keep a book now, before a write that must reach disk. */
  keeps?(characterId: string): boolean;
  /** Keeps a character's book (an empty one takes it away). False when it cannot be kept, as when no campaign is played or its file is of a later format. */
  write(characterId: string, book: StoredBook): boolean;
  /** Calls `listener` after every change of a book it keeps, whoever made it; returns the way to stop. A source without it is changed by its shelf alone. */
  onChange?(listener: (change: BookChange) => void): () => void;
  /** Writes every change that still waits; a source without it lets none wait. */
  flush?(): void;
  /** Books that must reach disk in the same write. */
  together?(keys: readonly string[]): void;
  /** Save a note or scene before the book remembers the write into it. */
  beforeSave?(key: string, path: string, save: () => Promise<void>, file?: TFile): void;
  /** Settles once this book is on disk. */
  written?(key: string): Promise<void>;
}

/**
 * The books the GM keeps, one per character. A book is its character's, so whoever plays that
 * character next finds it again. They are kept by the source (the campaign's books file); a book
 * that cannot be kept there, and one of a token that is no library token's, stays in memory for
 * as long as the shelf lives.
 */
export class BookShelf {
  private readonly memory = new Map<string, StoredBook>();

  constructor(private readonly source: BookSource = { read: () => undefined, write: () => false, keeps: () => false }) {}

  /** A character's book; an empty one while nothing was written into it. */
  of(characterId: string): StoredBook {
    return this.memory.get(characterId) ?? this.source.read(characterId) ?? EMPTY_BOOK;
  }

  /**
   * Forgets the books held in memory for want of a source, but those of tokens that are no library
   * token's: from now on the source (a campaign's books file just bound) holds each character's.
   */
  forgetKept(): void {
    for (const characterId of [...this.memory.keys()]) if (!characterId.startsWith(UNPLACED_PREFIX)) this.memory.delete(characterId);
  }

  /** Calls `listener` when the GM changed a kept book by hand, past the shelf; returns the way to stop. */
  onGmEdit(listener: (change: BookChange) => void): () => void {
    return this.source.onChange?.((change) => {
      if (change.byGm) listener(change);
    }) ?? ((): void => undefined);
  }

  /** Writes down now what the source would write a moment later. */
  writeDown(): void {
    this.source.flush?.();
  }

  /** Only a source that cannot take the book holds a waiting write back. */
  keeps(characterId: string): boolean {
    return !characterId.startsWith(UNPLACED_PREFIX) && this.source.keeps?.(characterId) !== false;
  }

  together(keys: readonly string[]): void {
    this.source.together?.(keys);
  }

  beforeSave(key: string, target: string | TFile, save: () => Promise<void>): void {
    if (typeof target === 'string') this.source.beforeSave?.(key, target, save);
    else this.source.beforeSave?.(key, target.path, save, target);
  }

  written(key: string): Promise<void> {
    return this.source.written?.(key) ?? Promise.resolve();
  }

  /** Keeps a character's book as it is now. */
  keep(characterId: string, book: StoredBook): void {
    if (!characterId.startsWith(UNPLACED_PREFIX) && this.source.write(characterId, book)) {
      this.memory.delete(characterId);
      return;
    }
    if (isEmptyBook(book)) this.memory.delete(characterId);
    else this.memory.set(characterId, book);
  }
}
