import { notedHighlights, noteHits, type NotedHighlight, type NoteHit } from '../read/noteHits';
import type { Highlight } from '../read/readerTypes';
import type { ShelfBookResult } from './shelfSearch';
import type { ShelfRecords } from './shelfTypes';

const NONE: readonly NotedHighlight[] = [];
const NO_LINES: ReadonlyMap<number, number> = new Map();

/**
 * The highlights the user wrote on in each book, for the search of all books: a book's record is read from disk the
 * first time the book is searched, never its PDF, and then kept. Every record written afterwards replaces what is kept
 * of its book, so a note just typed is found without reading the file again.
 */
export class ShelfNotes {
  private readonly kept = new Map<string, readonly NotedHighlight[]>();
  /** The highlights each kept entry was made of: a record written with the same highlights changes nothing. */
  private readonly from = new Map<string, readonly Highlight[]>();
  private readonly asked = new Set<string>();
  private reading = 0;
  private version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly records: ShelfRecords) {
    records.onWritten((sha256, highlights) => this.keep(sha256, highlights));
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Counts up whenever what is kept, or how much is still being read, changes. */
  readonly getSnapshot = (): number => this.version;

  /** Whether a record asked for is still being read. */
  get loading(): boolean { return this.reading > 0; }

  /** Reads the records of `books` not read before, in the background. */
  read(books: Iterable<string>): void {
    const before = this.reading;
    for (const sha256 of books) {
      if (this.asked.has(sha256)) continue;
      this.asked.add(sha256);
      this.reading++;
      const done = (highlights: readonly Highlight[]): void => {
        this.reading--;
        // A record written while its file was read is newer than what was read.
        if (this.kept.has(sha256)) this.tell();
        else this.keep(sha256, highlights);
      };
      this.records.highlights(sha256).then(done, () => done([]));
    }
    if (this.reading > before) this.tell();
  }

  /** The note hits of the book for `words`; none for a book not read yet. */
  hits(sha256: string, words: readonly string[]): NoteHit[] {
    return noteHits(this.kept.get(sha256) ?? NONE, words);
  }

  private keep(sha256: string, highlights: readonly Highlight[]): void {
    if (this.from.get(sha256) === highlights) return;
    this.from.set(sha256, highlights);
    this.kept.set(sha256, notedHighlights(highlights));
    this.tell();
  }

  private tell(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }
}

/**
 * The books that hold the search with their note hits, which lead each book's results and count among them: a book
 * whose text holds nothing joins with its notes alone, `titles` naming it. A note found as typed lifts a book to those.
 */
export function withNoteHits(books: readonly ShelfBookResult[], notes: ReadonlyMap<string, readonly NoteHit[]>, titles: ReadonlyMap<string, string>): ShelfBookResult[] {
  const joined = books.map((book) => {
    const hits = notes.get(book.sha256) ?? [];
    return hits.length === 0 ? book : { ...book, count: book.count + hits.length, tier: Math.min(book.tier, 1) as 0 | 1, notes: hits };
  });
  const listed = new Set(books.map((book) => book.sha256));
  for (const [sha256, hits] of notes) {
    if (listed.has(sha256) || hits.length === 0) continue;
    joined.push({ sha256, title: titles.get(sha256) ?? '', count: hits.length, tier: 1, top: [], byPage: [], pageLines: NO_LINES, shown: 0, alike: [], notes: hits });
  }
  return joined;
}
