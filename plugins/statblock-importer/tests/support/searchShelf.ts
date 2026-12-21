import type { BookSession } from '../../src/book/BookSession';
import { openPdfDocument } from '../../src/book/pdfDocument';
import { BookSearchIndex } from '../../src/read/bookSearchIndex';
import { Shelf } from '../../src/shelf/Shelf';
import type { ShelfBook } from '../../src/shelf/shelfTypes';
import type { StoredSearchIndex } from '../../src/store/searchIndexFiles';
import type { Highlight } from '../../src/read/readerTypes';
import { recordsStandIn } from './shelfRecords';
import { inPageWorkers } from './inPageWorkers';
import type { SearchPdf } from './searchStage';

/**
 * A library of invented books for the browser tests of the search of all books: each a PDF of `searchBook`, with its
 * index kept already (read once here by the plugin's own PDF worker) or not, so that it is read when all books are
 * searched. The book open in the panel is searched through the index it holds itself.
 */

export const TITLES = [
  'The Marrow Roads', 'Salt and Cinder', 'A Warden\'s Almanac', 'Beasts of the Low Fen', 'The Lantern Codex', 'Hollow Kings Rising', 'Tidewright\'s Manual', 'Under the Ninth Gate', 'Ashen Pilgrimage', 'The Quiet Mill',
  'Stormglass Atlas', 'Barrow Roads Gazetteer', 'Mirefolk and Others', 'The Glass Orchard', 'Emberwright\'s Craft', 'Songs of Willowreach', 'The Long Thaw', 'Gallowmere Nights', 'Ridge Wardens\' Rule', 'The Drowned Bell',
] as const;

/** The index of a PDF as it is kept on disk, read by the plugin's PDF worker. */
export async function storedIndexOf(pdf: SearchPdf): Promise<StoredSearchIndex> {
  const workers = inPageWorkers();
  const opening = await openPdfDocument({ workers, file: () => Promise.resolve(pdf.bytes.slice(0)), sampleText: false, unchanged: () => false, missingFile: '' });
  if (opening?.kind !== 'opened') throw new Error('The book did not open.');
  const { document } = opening;
  let kept: StoredSearchIndex | null = null;
  const index = new BookSearchIndex({
    sha256: pdf.sha256, pageCount: document.info.pageCount, mayExtract: true,
    files: { read: () => Promise.resolve(null), write: (_sha, data) => Promise.resolve(void (kept = data)), remove: () => Promise.resolve() },
    indexPages: (pages, signal, budgetMs) => document.indexPages?.(pages, signal, budgetMs) ?? Promise.resolve({ pages: [] }),
  });
  index.retain();
  for (let tries = 0; tries < 3000 && kept === null; tries++) await new Promise((done) => setTimeout(done, 10));
  index.dispose();
  document.close();
  if (!kept) throw new Error('The index was not made.');
  return kept;
}

export interface ShelfBookOf {
  readonly title: string;
  readonly sha256: string;
  readonly pageCount: number;
  /** Its index as kept on disk; `null` for a book never read for search, whose `pdf` is read then. */
  readonly stored: StoredSearchIndex | null;
  readonly pdf?: SearchPdf;
  /** The highlights its reader record keeps. */
  readonly highlights?: readonly Highlight[];
}

export interface BrowserShelf {
  readonly shelf: Shelf;
  /** The books shown at a press on one of their results, in order. */
  readonly shown: string[];
}

/** The shelf of `books`; `live` is the session of the book open in the panel, once there is one; no PDF is read before `gate`. */
export function browserShelf(books: readonly ShelfBookOf[], live: () => BookSession | null, gate: Promise<void> = Promise.resolve()): BrowserShelf {
  const disk = new Map(books.flatMap((book) => (book.stored ? [[book.sha256, book.stored] as const] : [])));
  const shown: string[] = [];
  const workers = inPageWorkers();
  const listed: ShelfBook[] = books.map(({ sha256, title, pageCount }) => ({ sha256, title, pageCount }));
  const shelf = new Shelf({
    books: () => listed,
    onBooks: () => () => undefined,
    files: {
      read: (sha256) => Promise.resolve(disk.get(sha256) ?? null),
      write: (sha256, data) => Promise.resolve(void disk.set(sha256, data)),
      remove: (sha256) => Promise.resolve(void disk.delete(sha256)),
    },
    openIndex: (sha256) => (live()?.sha256 === sha256 ? live()?.searchIndex ?? null : null),
    openPdf: async (sha256) => {
      const pdf = books.find((book) => book.sha256 === sha256)?.pdf;
      if (!pdf) return null;
      await gate;
      const opening = await openPdfDocument({ workers, file: () => Promise.resolve(pdf.bytes.slice(0)), sampleText: false, unchanged: () => false, missingFile: '' });
      if (opening?.kind !== 'opened') return null;
      const { document } = opening;
      const read = document.indexPages?.bind(document);
      return read ? { mayExtract: document.info.mayExtract, indexPages: read, close: () => document.close() } : null;
    },
    show: (sha256) => void shown.push(sha256),
    records: recordsStandIn(new Map(books.flatMap((book) => (book.highlights ? [[book.sha256, book.highlights] as const] : [])))).records,
  });
  return { shelf, shown };
}
