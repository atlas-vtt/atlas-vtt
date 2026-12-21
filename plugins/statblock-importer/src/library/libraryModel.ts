import type { BookStage } from '../book/bookStatus';
import type { DraftPdf } from '../book/pdfRecord';
import type { BookSession } from '../book/BookSession';
import { isUnopened, type BookEntry } from '../store/bookEntry';

/**
 * The library as one list: every book with an entry and every book a job of this session holds, each with its title,
 * how far it has come, where its PDF is and whether its cover is drawn, the latest worked on first. A job's book is
 * newer than its entry. Pure.
 */

/** Where a book's PDF is. */
export type BookPdf =
  | { readonly kind: 'vault'; readonly path: string }
  /** A file from outside the vault, held by a job of this session. */
  | { readonly kind: 'session' }
  /** Looked for in the vault by its hash. */
  | { readonly kind: 'looking' }
  /** Found nowhere in the vault; `was` where it last lay there, none for a PDF opened from outside it. */
  | { readonly kind: 'missing'; readonly was?: string };

export interface LibraryBook {
  readonly sha256: string;
  /** The PDF's file name without its extension. */
  readonly title: string;
  readonly stage: BookStage;
  readonly pdf: BookPdf;
  /** The cover's width over its height, known before it is drawn; `null` where nothing says. */
  readonly aspect: number | null;
  /** Its cover is drawn and kept. */
  readonly cover: boolean;
  /** It was added and has not been opened since. */
  readonly unopened: boolean;
  /** The job of this session that holds it. */
  readonly sessionId: string | null;
  /** The Atlas collection it is in; `null` for none known. */
  readonly collectionId: string | null;
  readonly changedAt: number;
}

/** A job of this session as the library sees it. */
export interface LiveBook {
  readonly sha256: string;
  readonly sessionId: string;
  readonly fileName: string;
  readonly vaultPath: string | null;
  /** `null` for a job whose reading failed. */
  readonly stage: BookStage | null;
  readonly firstPage: { readonly width: number; readonly height: number } | null;
  readonly changedAt: number;
}

/** A job of this session as the library lists it. */
export function liveOf(job: Pick<BookSession, 'sha256' | 'sessionId' | 'fileName' | 'source' | 'document' | 'createdAt' | 'getStatus'>): LiveBook {
  const first = job.document.pageSize(0);
  return {
    sha256: job.sha256,
    sessionId: job.sessionId,
    fileName: job.fileName,
    vaultPath: job.source.kind === 'vault' ? job.source.path : null,
    stage: job.getStatus().stage,
    firstPage: first.width > 0 && first.height > 0 ? first : null,
    changedAt: job.createdAt,
  };
}

export interface LibraryParts {
  readonly entries: ReadonlyMap<string, BookEntry>;
  readonly live: readonly LiveBook[];
  /** Where the PDF of each book was found; one not in it is taken to lie where it last lay until the library has looked. */
  readonly places: ReadonlyMap<string, BookPdf>;
  readonly covers: ReadonlySet<string>;
}

const PDF_EXTENSION = /\.pdf$/i;

/** A book's title: its PDF's file name, at its vault place where it has one, without the extension and the blanks around it. */
export function titleOf(fileName: string, vaultPath: string | null): string {
  const name = (vaultPath ? vaultPath.slice(vaultPath.lastIndexOf('/') + 1) : fileName).trim();
  return name.replace(PDF_EXTENSION, '').trim() || name;
}

/** Where a book's PDF is before the library has looked: where it last lay, else looked for. */
function lastPlace(pdf: DraftPdf, place: BookPdf | undefined): BookPdf {
  return place ?? (pdf.vaultPath ? { kind: 'vault', path: pdf.vaultPath } : { kind: 'looking' });
}

/** A page's width over its height; `null` where it has no size. */
export function aspectOf(page: { readonly width: number; readonly height: number } | null): number | null {
  return page && page.width > 0 && page.height > 0 ? page.width / page.height : null;
}

/** A book a job of this session holds; its PDF as it lies, but missing, or handed in from outside, where the library found it gone from the vault since (`place`). */
function liveBook(live: LiveBook, entry: BookEntry | undefined, place: BookPdf | undefined, covers: ReadonlySet<string>): LibraryBook | null {
  const { stage } = live;
  if (!stage) return null;
  return {
    sha256: live.sha256,
    title: entry ? titleOf(entry.pdf.fileName, entry.pdf.vaultPath) : titleOf(live.fileName, live.vaultPath),
    stage,
    pdf: place?.kind === 'missing' || place?.kind === 'session' ? place : live.vaultPath ? { kind: 'vault', path: entry?.pdf.vaultPath ?? live.vaultPath } : { kind: 'session' },
    aspect: aspectOf(live.firstPage ?? entry?.pdf.firstPage ?? null),
    cover: covers.has(live.sha256),
    unopened: isUnopened(entry),
    sessionId: live.sessionId,
    collectionId: entry?.collectionId ?? null,
    changedAt: Math.max(live.changedAt, entry?.workedAt ?? 0),
  };
}

function entryBook(entry: BookEntry, place: BookPdf | undefined, covers: ReadonlySet<string>): LibraryBook {
  const { pdf } = entry;
  return {
    sha256: pdf.sha256,
    title: titleOf(pdf.fileName, pdf.vaultPath),
    stage: entry.progress,
    pdf: lastPlace(pdf, place),
    aspect: aspectOf(pdf.firstPage),
    cover: covers.has(pdf.sha256),
    unopened: isUnopened(entry),
    sessionId: null,
    collectionId: entry.collectionId,
    changedAt: entry.workedAt,
  };
}

export function libraryBooks({ entries, live, places, covers }: LibraryParts): readonly LibraryBook[] {
  const result: LibraryBook[] = [];
  const shown = new Set<string>();
  for (const each of live) {
    const book = liveBook(each, entries.get(each.sha256), places.get(each.sha256), covers);
    if (!book) continue;
    shown.add(book.sha256);
    result.push(book);
  }
  for (const entry of entries.values()) {
    if (!shown.has(entry.pdf.sha256)) result.push(entryBook(entry, places.get(entry.pdf.sha256), covers));
  }
  return result.sort((a, b) => b.changedAt - a.changedAt || a.title.localeCompare(b.title));
}
