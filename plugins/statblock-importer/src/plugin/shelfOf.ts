import type { App } from 'obsidian';
import type { AtlasBookNames } from '../atlas/atlasBookNames';
import type { BookSessions } from '../book/BookSessions';
import { openPdfDocument, type PdfWorkers } from '../book/pdfDocument';
import type { BookLibrary } from '../library/BookLibrary';
import { Shelf } from '../shelf/Shelf';
import type { ShelfBook, ShelfPdf } from '../shelf/shelfTypes';
import type { BookStore } from '../store/bookStore';
import { vaultPdfInput } from './pdfSources';

export interface ShelfParts {
  readonly app: App;
  readonly library: Pick<BookLibrary, 'getSnapshot' | 'subscribe'>;
  readonly names: Pick<AtlasBookNames, 'name' | 'subscribe'>;
  readonly files: Pick<BookStore, 'entry' | 'searchIndexes'>;
  readonly sessions: Pick<BookSessions, 'forBook'>;
  readonly workers: PdfWorkers;
  readonly missingFile: string;
  readonly show: (sha256: string) => void;
}

/**
 * The library's books for the search of all of them: every book the library lists whose page count it knows, under
 * the name Atlas's library shows it by. A book never read for search is read from its PDF where that lies in the
 * vault, in a document opened for that alone; a PDF with another hash there is not the book's.
 */
export function shelfOf({ app, library, names, files, sessions, workers, missingFile, show }: ShelfParts): Shelf {
  const books = (): ShelfBook[] => library.getSnapshot().books.flatMap((book) => {
    const pageCount = files.entry(book.sha256)?.pdf.pageCount ?? sessions.forBook(book.sha256)?.document.info.pageCount ?? 0;
    return pageCount > 0 ? [{ sha256: book.sha256, title: names.name(book.sha256) ?? book.title, pageCount }] : [];
  });
  const openPdf = async (sha256: string): Promise<ShelfPdf | null> => {
    const place = library.getSnapshot().books.find((book) => book.sha256 === sha256)?.pdf;
    const file = place?.kind === 'vault' ? app.vault.getFileByPath(place.path) : null;
    if (!file) return null;
    const opening = await openPdfDocument({ workers, file: () => vaultPdfInput(app, file), sampleText: false, unchanged: () => false, missingFile });
    if (opening?.kind !== 'opened') return null;
    const { document } = opening;
    const read = document.indexPages?.bind(document);
    if (document.info.sha256 !== sha256 || !read) {
      document.close();
      return null;
    }
    return { mayExtract: document.info.mayExtract, indexPages: read, close: () => document.close() };
  };
  return new Shelf({
    books,
    onBooks: (listener) => {
      const offs = [library.subscribe(listener), names.subscribe(listener)];
      return () => offs.forEach((off) => off());
    },
    files: files.searchIndexes,
    openIndex: (sha256) => sessions.forBook(sha256)?.searchIndex ?? null,
    openPdf,
    show,
  });
}
