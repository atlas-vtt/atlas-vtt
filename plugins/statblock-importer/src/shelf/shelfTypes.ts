import type { BookSearchIndex, SearchIndexStore } from '../read/bookSearchIndex';
import type { NoteHit } from '../read/noteHits';
import type { Highlight } from '../read/readerTypes';
import type { HeadingHit, TextLineHit } from '../read/searchModel';
import type { IndexedPageBatch } from '../worker/protocol';

/** A book of the library as the search of all books needs it: which it is, what it is called, how many pages it has. */
export interface ShelfBook {
  readonly sha256: string;
  readonly title: string;
  readonly pageCount: number;
  /** True when the book's PDF file is no longer in the vault (its cached index may still answer search). */
  readonly missing?: boolean;
}

/** A book's PDF opened to read its text for the search and for nothing else; closed once that is read. */
export interface ShelfPdf {
  /** Whether the PDF lets its text be copied; one that does not is not searched. */
  readonly mayExtract: boolean;
  readonly indexPages: (pages: readonly number[], signal: AbortSignal, budgetMs?: number) => Promise<IndexedPageBatch>;
  readonly close: () => void;
}

export interface ShelfDeps {
  /** The library's books now, and a way to hear of a change. */
  readonly books: () => readonly ShelfBook[];
  readonly onBooks: (listener: () => void) => () => void;
  /** The books' search indexes on disk. */
  readonly files: SearchIndexStore;
  /** The index a book that is open holds already; `null` for a book no one has open. */
  readonly openIndex: (sha256: string) => BookSearchIndex | null;
  /** Opens a book's PDF where the library finds it; `null` where it is not found. */
  readonly openPdf: (sha256: string) => Promise<ShelfPdf | null>;
  /** Shows the book, in a panel or wherever books are shown. */
  readonly show: (sha256: string) => void;
  /** The books' reader records, for the notes on their highlights. */
  readonly records: ShelfRecords;
}

/** The books' reader records, as far as the search of all books reads them: their highlights. */
export interface ShelfRecords {
  /** A book's highlights as its record on disk holds them; none where it has no record. */
  readonly highlights: (sha256: string) => Promise<readonly Highlight[]>;
  /** Hears of each record written, with its book's hash and its highlights as written. */
  readonly onWritten: (listener: (sha256: string, highlights: readonly Highlight[]) => void) => () => void;
}

/** What a search hands to the book it opens: the query, and the result that was pressed, to show there with its marks. */
export interface Handover {
  readonly query: string;
  /** `null`: the book itself was pressed, and it opens on its own list of results. */
  readonly hit: HeadingHit | TextLineHit | NoteHit | null;
  /** The book's words one letter off a typed one that were found in its place. */
  readonly alike: readonly string[];
}

/** A book whose index the shelf holds. */
export interface ShelfHeld {
  readonly book: ShelfBook;
  readonly index: BookSearchIndex;
}

export interface ShelfSnapshot {
  /** Counts up whenever a book has more to search or the books change. */
  readonly revision: number;
  /** The books that can be searched, by title. */
  readonly books: readonly ShelfHeld[];
  /** Books never read for search before, whose PDFs are being read now or wait their turn. */
  readonly reading: number;
  /** Books whose kept index is still coming into memory: a moment's work, which is waited for and not told. */
  readonly loading: number;
  /** Books found to be scanned, with no text to search, as they were read just now. */
  readonly scanned: number;
}
