import type { DraftPdf } from '../book/pdfRecord';
import type { BookStore } from '../store/bookStore';
import { draftReadingOf, newReaderRecord, parseReaderRecord } from './readerRecord';
import type { ReaderRecord } from './readerTypes';

/**
 * The book's reader record, reading only: its file, else one made now (`made`), which is not written yet. A book opened
 * without a record takes the page and bookmarks its draft kept, once.
 */
export async function readReaderRecord(books: Pick<BookStore, 'readers' | 'drafts'>, pdf: DraftPdf): Promise<{ readonly record: ReaderRecord; readonly made: boolean }> {
  const kept = await books.readers.open(pdf);
  if (kept) return { record: kept, made: false };
  const fromDraft = await books.drafts.readWith(pdf.sha256, (text) => draftReadingOf(text, pdf.pageCount));
  return { record: newReaderRecord(pdf, fromDraft), made: true };
}

/** Writes a reader record made now; a failure is logged, and the book opens on it all the same. */
export function keepReaderRecord(books: Pick<BookStore, 'readers'>, record: ReaderRecord): Promise<void> {
  return books.readers.write(record).catch((error: unknown) => console.error('[Atlas Statblock Importer] The reader record could not be written', error));
}

/** The book's reader record: its file, else one made now and written at once. */
export async function openReaderRecord(books: Pick<BookStore, 'readers' | 'drafts'>, pdf: DraftPdf): Promise<ReaderRecord> {
  const { record, made } = await readReaderRecord(books, pdf);
  if (made) await keepReaderRecord(books, record);
  return record;
}

/** Whether the book's reader record holds a bookmark or a highlight; a record that is there and cannot be read counts as marked. */
export async function isMarked(books: Pick<BookStore, 'readers'>, sha256: string): Promise<boolean> {
  const marked = await books.readers.readWith(sha256, (text) => {
    const record = parseReaderRecord(text, sha256);
    return { marked: !record || record.bookmarks.length > 0 || record.highlights.length > 0 };
  });
  return marked?.marked ?? false;
}
