import { keepKnown, knownInfo, sameStamp, type FileStamp } from '../library/knownPdfs';
import { keepReaderRecord, readReaderRecord } from '../read/readerFiles';
import type { ReaderRecord } from '../read/readerTypes';
import type { KeptReading } from '../scanJob/reading/keptReading';
import { readingRoute } from '../scanJob/reading/readingRoute';
import type { BookDraft } from '../scanJob/book/bookDraft';
import type { PdfDocInfo } from '../source/pdfTypes';
import type { BookStore } from '../store/bookStore';
import type { BookSource } from './bookSource';
import type { Hold } from './BookLives';
import type { PdfFileInput } from '../worker/protocol';
import { draftPdfOf, type DraftPdf } from './pdfRecord';
import { openPdfDocument, type DocumentOpening, type PdfDocument, type PdfWorkers } from './pdfDocument';

/**
 * A book's PDF opened in two parts: the PDF itself, in a worker, before its hash is known (it reads and writes nothing
 * of the book); then, within the book's life (`BookLives`), what was kept of the book read and its records kept.
 */

/** Why a PDF cannot be opened at all, so it can be neither read nor shown. */
export type Unopened =
  | { readonly kind: 'password' | 'not-pdf' | 'too-large' }
  | { readonly kind: 'damaged'; readonly message: string };

function unopenedOf(opened: Exclude<DocumentOpening, { readonly kind: 'opened' }>): Unopened {
  if (opened.kind === 'password-required' || opened.kind === 'password-wrong') return { kind: 'password' };
  return opened.kind === 'damaged' ? { kind: 'damaged', message: opened.message } : { kind: opened.kind };
}

/** A PDF opened as a book's: its document, what it is, and its vault file as it was stamped before its bytes were read. */
export interface OpenedPdf {
  readonly document: PdfDocument;
  readonly info: PdfDocInfo;
  readonly pdf: DraftPdf;
  readonly stamp: FileStamp | null;
}

export interface PdfOpening {
  readonly workers: PdfWorkers;
  readonly books: Pick<BookStore, 'pdfs'>;
  readonly missingFile: string;
  /** Whether to sample pages for text coverage (only needed when extracting statblocks). */
  readonly sampleText?: boolean;
  /** A vault file as Obsidian sees it now; `null` for a file from outside the vault. */
  readonly stamp: (source: BookSource) => FileStamp | null;
  readonly unavailable?: (fileName: string) => void;
  readonly unopened: (fileName: string, why: Unopened) => void;
  /** The file of the book with this hash is no longer its PDF. */
  readonly lost?: (sha256: string) => void;
  /** Hears how many of the PDF's bytes the opening hashed, of `total`. */
  readonly read?: (bytes: number, total: number) => void;
}

export async function openPdf(opening: PdfOpening, fileName: string, source: BookSource, file: () => Promise<PdfFileInput | null>, sha256: string | null): Promise<OpenedPdf | null> {
  // Stamped before the bytes are read: a file changed while it is read is not kept under the old stamp.
  const stamp = opening.stamp(source);
  const sampleText = opening.sampleText !== false;
  const known = sha256 === null ? Promise.resolve(null) : knownInfo(opening.books.pdfs, sha256, stamp);
  const opened = await openPdfDocument({ workers: opening.workers, file, known, sampleText, unchanged: () => sameStamp(stamp, opening.stamp(source)), missingFile: opening.missingFile, ...(opening.lost ? { lost: opening.lost } : {}), ...(opening.read ? { read: opening.read } : {}) });
  if (!opened) opening.unavailable?.(fileName);
  else if (opened.kind !== 'opened') opening.unopened(fileName, unopenedOf(opened));
  if (opened?.kind !== 'opened') return null;
  const { document } = opened;
  const matched = sha256 === null || document.info.sha256 === sha256 ? document.info : null;
  // A file MuPDF finds no page in is no PDF to the GM, though it may begin as one: what follows its first line is not.
  if (matched?.pageCount === 0) opening.unopened(fileName, { kind: 'not-pdf' });
  if (!matched || matched.pageCount === 0) {
    document.close();
    return null;
  }
  return { document, info: matched, pdf: draftPdfOf(matched, fileName, source), stamp };
}

/** What was kept of a book whose PDF opened, read within its life. */
export interface KeptBook {
  readonly readable: 'scan' | 'text' | null;
  readonly keptReading: KeptReading | null;
  readonly keptDraft: BookDraft | null;
  readonly reader: { readonly record: ReaderRecord; readonly made: boolean };
  /** What the PDF is was known from when it was last opened from this file. */
  readonly wasKnown: boolean;
}

export async function readKept(books: Pick<BookStore, 'drafts' | 'readings' | 'readers' | 'pdfs'>, { info, pdf, stamp }: OpenedPdf, hold: Hold, sampleText = true): Promise<KeptBook> {
  const route = readingRoute(info);
  const [draft, kept, reader, known] = await hold(Promise.all([books.drafts.open(pdf), books.readings.read(info.sha256), readReaderRecord(books, pdf), knownInfo(books.pdfs, info.sha256, stamp)]));
  const wasKnown = known !== null && (!sampleText || known.pageCount === 0 || known.textCoverage.sampled.length > 0);
  return {
    reader, wasKnown,
    readable: route.kind === 'scan' || route.kind === 'text' ? route.kind : null,
    keptReading: kept?.pdf.pageCount === info.pageCount ? kept : null,
    keptDraft: draft?.pdf.pageCount === info.pageCount ? draft : null,
  };
}

/**
 * What an opening writes of its book before its job is added: its entry in `collectionId` where the book is added to one,
 * its reader record where it was made (its entry with it), where its PDF lies, what its PDF is.
 */
export async function keepBook(books: BookStore, { info, pdf, stamp }: OpenedPdf, { reader, wasKnown }: KeptBook, hold: Hold, collectionId: string | null = null): Promise<void> {
  if (collectionId !== null) await hold(books.enter(pdf, collectionId));
  if (reader.made) await hold(keepReaderRecord(books, reader.record));
  await hold(books.seen(pdf));
  if (stamp && !wasKnown) await hold(keepKnown(books.pdfs, stamp, info));
}
