import { BookSearchIndex, type SearchIndexStore } from '../../src/read/bookSearchIndex';
import type { RawIndexPage } from '../../src/read/headingDetect';
import { Shelf } from '../../src/shelf/Shelf';
import type { ShelfBook, ShelfPdf } from '../../src/shelf/shelfTypes';
import type { StoredSearchIndex } from '../../src/store/searchIndexFiles';
import type { Highlight } from '../../src/read/readerTypes';
import { recordsStandIn, type RecordsStandIn } from './shelfRecords';

/**
 * A library of invented books for the search of all of them: each book is its pages' lines (one that starts with `# `
 * is set as a heading), with its index on disk already or not, its PDF there or gone, its text free or not to copy.
 * It counts what the shelf opens.
 */

export interface StageBook {
  readonly title: string;
  /** No pages with a line make a scanned book. */
  readonly pages: readonly (readonly string[])[];
  /** Its index is on disk, as of a book opened before; else its PDF is read. */
  readonly indexed?: boolean;
  /** Its PDF is not where the library has it. */
  readonly gone?: boolean;
  /** Its PDF does not let its text be copied. */
  readonly restricted?: boolean;
  /** The highlights its reader record keeps. */
  readonly highlights?: readonly Highlight[];
}

export function rawPage(lines: readonly string[]): RawIndexPage {
  return {
    height: 792,
    lines: lines.map((line, at) => {
      const heading = line.startsWith('# ');
      return { text: heading ? line.slice(2) : line, size: heading ? 18 : 10, bold: heading, rect: [54, 100 + at * 20, 320, 112 + at * 20] as const, block: at };
    }),
  };
}

export interface ShelfStage {
  readonly shelf: Shelf;
  readonly books: ShelfBook[];
  /** The index files on disk, by book. */
  readonly disk: Map<string, StoredSearchIndex>;
  /** The books whose PDF was opened, in order, and those open now. */
  readonly opened: string[];
  readonly open: Set<string>;
  /** The most PDFs that were open at one time. */
  readonly mostOpen: () => number;
  /** The books shown, in order. */
  readonly shown: string[];
  /** Lets the PDFs held at their first page (`hold`) be read on. */
  readonly release: () => void;
  /** The index a book that is open holds: set to stand in for an open book. */
  readonly live: Map<string, BookSearchIndex>;
  readonly setBooks: (books: readonly ShelfBook[]) => void;
  /** The books' reader records. */
  readonly records: RecordsStandIn;
}

export const shaOf = (at: number): string => `book-${at}`;

/** The index of `pages` as it is kept on disk, made by reading them as a book's are read. */
export async function storedIndexOf(pages: readonly (readonly string[])[]): Promise<StoredSearchIndex> {
  let kept: StoredSearchIndex | null = null;
  const index = new BookSearchIndex({
    sha256: 'made', pageCount: pages.length, mayExtract: true,
    files: { read: () => Promise.resolve(null), write: (_sha, data) => Promise.resolve(void (kept = data)), remove: () => Promise.resolve() },
    indexPages: (asked) => Promise.resolve({ pages: asked.map((page) => ({ page, data: rawPage(pages[page] ?? []) })) }),
  });
  index.retain();
  for (let tries = 0; tries < 400 && kept === null; tries++) await new Promise((done) => setTimeout(done, 5));
  index.dispose();
  if (!kept) throw new Error('The index was not made.');
  return kept;
}

/** The shelf over `library`; `hold` keeps every PDF opened at its first read until `release`. */
export async function shelfStage(library: readonly StageBook[], { hold = false }: { hold?: boolean } = {}): Promise<ShelfStage> {
  const disk = new Map<string, StoredSearchIndex>();
  const byHash = new Map(library.map((book, at) => [shaOf(at), book]));
  for (const [sha256, book] of byHash) if (book.indexed) disk.set(sha256, await storedIndexOf(book.pages));
  let books: ShelfBook[] = library.map((book, at) => ({ sha256: shaOf(at), title: book.title, pageCount: book.pages.length, ...(book.gone && { missing: true }) }));
  const listeners = new Set<() => void>();
  const opened: string[] = [];
  const open = new Set<string>();
  const shown: string[] = [];
  const live = new Map<string, BookSearchIndex>();
  let most = 0;
  let release: () => void = () => undefined;
  const gate = hold ? new Promise<void>((done) => { release = done; }) : Promise.resolve();
  const records = recordsStandIn(new Map([...byHash].flatMap(([sha256, book]) => (book.highlights ? [[sha256, book.highlights] as const] : []))));
  const files: SearchIndexStore = {
    read: (sha256) => Promise.resolve(disk.get(sha256) ?? null),
    write: (sha256, data) => Promise.resolve(void disk.set(sha256, data)),
    remove: (sha256) => Promise.resolve(void disk.delete(sha256)),
  };
  const openPdf = (sha256: string): Promise<ShelfPdf | null> => {
    const book = byHash.get(sha256);
    if (!book || book.gone) return Promise.resolve(null);
    opened.push(sha256);
    open.add(sha256);
    most = Math.max(most, open.size);
    return Promise.resolve({
      mayExtract: !book.restricted,
      indexPages: async (asked) => {
        await gate;
        return { pages: asked.map((page) => ({ page, data: rawPage(book.pages[page] ?? []) })) };
      },
      close: () => void open.delete(sha256),
    });
  };
  const shelf = new Shelf({
    books: () => books,
    onBooks: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    files,
    openIndex: (sha256) => live.get(sha256) ?? null,
    openPdf,
    show: (sha256) => void shown.push(sha256),
    records: records.records,
  });
  return {
    shelf, books, disk, opened, open, shown, live, release, records,
    mostOpen: () => most,
    setBooks: (next) => {
      books = [...next];
      for (const listener of listeners) listener();
    },
  };
}

/** Waits until `check` holds, a few seconds at most. */
export async function until(check: () => boolean): Promise<void> {
  for (let tries = 0; tries < 400 && !check(); tries++) await new Promise((done) => setTimeout(done, 10));
}
