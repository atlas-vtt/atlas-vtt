import { BookReader } from '../../src/read/BookReader';
import { newReaderRecord } from '../../src/read/readerRecord';
import type { ReaderPage, ReaderRecord } from '../../src/read/readerTypes';
import type { DraftPdf } from '../../src/book/pdfRecord';

/** A book's reader whose record is kept in memory, written nowhere, and whose pages are `pages` (none answer where not given). */
export function memoryReader(pdf: DraftPdf, record: ReaderRecord = newReaderRecord(pdf), pages: (page: number) => Promise<ReaderPage> = () => new Promise(() => undefined)): BookReader {
  return new BookReader(record, { files: { write: async () => undefined, remove: async () => undefined }, page: pages });
}
