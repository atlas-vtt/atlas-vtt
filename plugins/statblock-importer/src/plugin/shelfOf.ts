import type { App } from 'obsidian';
import type { AtlasBookNames } from '../atlas/atlasBookNames';
import type { BookSessions } from '../book/BookSessions';
import { openPdfDocument, type PdfWorkers } from '../book/pdfDocument';
import type { BookLibrary } from '../library/BookLibrary';
import type { PageNumbers } from '../read/pageNumbers';
import { Shelf } from '../shelf/Shelf';
import { bookTitle, isFileName } from '../shelf/bookTitle';
import { printedNumbersOf } from '../shelf/shelfNumbers';
import type { ShelfBook, ShelfHeld, ShelfPdf } from '../shelf/shelfTypes';
import { bookNumbers } from '../ui/read/bookNumbers';
import type { BookStore } from '../store/bookStore';
import { vaultPdfInput } from './pdfSources';

export interface ShelfParts {
  readonly app: App;
  readonly library: Pick<BookLibrary, 'getSnapshot' | 'subscribe'>;
  readonly names: Pick<AtlasBookNames, 'name' | 'subscribe'>;
  readonly files: Pick<BookStore, 'entry' | 'searchIndexes' | 'readers' | 'pdfs'>;
  readonly sessions: Pick<BookSessions, 'forBook'>;
  readonly workers: PdfWorkers;
  readonly missingFile: string;
  readonly show: (sha256: string) => void;
}

/**
 * The library's books for the search of all of them: every book the library lists whose page count it knows, under
 * the name Atlas's library shows it by, or the PDF's own title where that name is only its file's (`bookTitle`). A
 * book never read for search is read from its PDF where that lies in the vault, in a document opened for that alone; a
 * PDF with another hash there is not the book's.
 */
export function shelfOf({ app, library, names, files, sessions, workers, missingFile, show }: ShelfParts): Shelf {
  // The PDFs' own titles, read from what was kept of each when it was last opened; `null` for none, or none yet.
  const pdfTitles = new Map<string, string | null>();
  const titlesRead = new Set<() => void>();
  const pdfTitle = (sha256: string): string | null => {
    const open = sessions.forBook(sha256)?.document.info.title;
    if (open !== undefined) return open;
    if (!pdfTitles.has(sha256)) {
      pdfTitles.set(sha256, null);
      void files.pdfs.read(sha256).then((known) => {
        if (!known?.info.title) return;
        pdfTitles.set(sha256, known.info.title);
        for (const listener of [...titlesRead]) listener();
      }, () => undefined);
    }
    return pdfTitles.get(sha256) ?? null;
  };
  const books = (): ShelfBook[] => library.getSnapshot().books.flatMap((book) => {
    const pageCount = files.entry(book.sha256)?.pdf.pageCount ?? sessions.forBook(book.sha256)?.document.info.pageCount ?? 0;
    const name = names.name(book.sha256) ?? book.title;
    return pageCount > 0 ? [{ sha256: book.sha256, title: isFileName(name) ? bookTitle(name, pdfTitle(book.sha256)) : name, pageCount, ...(book.pdf.kind === 'missing' && { missing: true }) }] : [];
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
      titlesRead.add(listener);
      const offs = [library.subscribe(listener), names.subscribe(listener), () => titlesRead.delete(listener)];
      return () => offs.forEach((off) => off());
    },
    files: files.searchIndexes,
    openIndex: (sha256) => sessions.forBook(sha256)?.searchIndex ?? null,
    openPdf,
    show,
    records: {
      highlights: async (sha256) => (await files.readers.read(sha256))?.highlights ?? [],
      onWritten: (listener) => files.readers.onWritten((record) => listener(record.pdf.sha256, record.highlights)),
    },
  });
}

/**
 * A book's page numbers as the search of all books names its pages: those an open book's reader knows by its labels or
 * its print, else those read off its index (`printedNumbersOf`) by its first page's height; `null` where neither knows.
 */
export function shelfNumbers({ files, sessions }: Pick<ShelfParts, 'files' | 'sessions'>): (held: ShelfHeld) => PageNumbers | null {
  return (held) => {
    const { sha256, pageCount } = held.book;
    const session = sessions.forBook(sha256);
    const read = session ? bookNumbers(session, pageCount).getSnapshot() : null;
    if (read && read.source !== 'file') return read;
    const height = files.entry(sha256)?.pdf.firstPage?.height;
    return height ? printedNumbersOf(held, height) : null;
  };
}
