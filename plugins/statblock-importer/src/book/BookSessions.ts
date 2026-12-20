import type { Shelf } from '../shelf/Shelf';
import type { App } from 'obsidian';
import type { AtlasSource } from '../atlas/atlas';
import { readingShare, type BookStatus } from './bookStatus';
import { storedSystem, type LastSystem } from '../extract/bookSystem';
import { Extraction } from '../extract/Extraction';
import type { PdfDocument, PdfWorkers } from './pdfDocument';
import type { FileStamp } from '../library/knownPdfs';
import type { BookStore } from '../store/bookStore';
import { BookReading } from '../scanJob/reading/bookReading';
import { routedReader } from '../scanJob/reading/readingRoute';
import type { StatblockReaders } from '../scanJob/reading/statblockReader';
import { BookSession } from './BookSession';
import { BookRecognition, type RunRecogniser } from '../scanJob/recognition/bookRecognition';
import type { PdfDocInfo } from '../source/pdfTypes';
import { renderHelpers } from './workerScanPages';
import type { BookSource } from './bookSource';
import { BookLives, type Hold, type Ticket } from './BookLives';
import { keepBook, openPdf, readKept, type KeptBook, type OpenedPdf, type Unopened } from './bookOpening';
import { stoppedTask, type PdfFileInput } from '../worker/protocol';
import { TokenWork } from '../tokens/TokenWork';
import { BUILD_EXTRACTS } from '../plugin/extracts';

/**
 * The book jobs of this session: a PDF is probed once (opened in a worker to see what its pages
 * are), and one the importer may read gets a job, which keeps that worker, and the reader its pages
 * call for. Jobs are kept in memory only: a restart forgets them, and nothing of the vault depends on
 * them. A book has its reading and its draft on disk, and its PDF opens on them again.
 */

/** A job as the resume pill lists it. */
export interface SessionSummary {
  readonly sessionId: string;
  readonly fileName: string;
  readonly source: BookSource;
  readonly share: number;
  readonly pending: BookStatus['pending'];
  readonly updatedAt: number;
}

export type { Unopened } from './bookOpening';

/** What an add of the PDF asks of its opening besides the book's job. */
export interface ProbeAdd {
  /** The collection a book new to the library is added to: it is there from the first. `null` leaves it where Atlas puts it. */
  readonly collectionId: string | null;
  /** Says why the PDF could not be added, in place of why it could not be opened. */
  readonly unopened?: (fileName: string, why: Unopened) => void;
  /** Hears how many of the PDF's bytes its opening hashed, of `total`. */
  readonly read?: (bytes: number, total: number) => void;
}

/** What sessions are made of, whether they extract statblocks or not. */
export interface SessionsParts {
  readonly app: App;
  readonly workers: PdfWorkers;
  readonly unnamed: string;
  readonly unnamedToken: string;
  readonly missingFile: string;
  /** The books' files: drafts, readings, reader records and their PDFs as last opened in full. */
  readonly books: BookStore;
  readonly atlas: AtlasSource;
  /** A vault file as Obsidian sees it now. */
  readonly stampOf: (path: string) => FileStamp | null;
  /** Says why a PDF could not be opened. */
  readonly unopened: (fileName: string, why: Unopened) => void;
  /** The game system the last book was read for, which the next book is offered first. */
  readonly lastSystem: LastSystem;
  /** The library's books as a search reaches them all, once the importer has made it. */
  readonly shelf?: () => Shelf | null;
}

/** Sessions that extract the books' statblocks, as sessions do that do not say otherwise. */
interface ExtractingSessions extends SessionsParts {
  readonly extracts?: true;
  /** The readers, made when the first job needs one. */
  readonly readers: () => StatblockReaders;
  /** Our recogniser of whole pages, for one recognition of a scanned book's pages; without it a scanned book is never taught. */
  readonly recogniser?: () => RunRecogniser;
}

/** Sessions of a build that extracts no statblocks: each book's second tab makes tokens, and nothing reads for statblocks. */
interface TokenSessions extends SessionsParts {
  readonly extracts: false;
  readonly readers?: never;
  readonly recogniser?: never;
}

export type BookSessionsDeps = ExtractingSessions | TokenSessions;

function newSessionId(): string {
  return `book-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function summaryOf(job: BookSession): SessionSummary {
  const { stage, pending } = job.getStatus();
  return { sessionId: job.sessionId, fileName: job.fileName, source: job.source, share: readingShare(stage), pending, updatedAt: job.createdAt };
}

export class BookSessions {
  /** The queue each book's life runs in: its openings here, its locating and forgetting in the library. */
  readonly lives = new BookLives();
  private readonly jobs = new Map<string, BookSession>();
  private readonly offs = new Map<string, () => void>();
  private readonly listeners = new Set<() => void>();
  private readonly losses = new Set<(sha256: string) => void>();
  private snapshot: readonly SessionSummary[] = [];
  private readers: StatblockReaders | null = null;
  /** Whether the books' statblocks are extracted, which every part of the importer outside a book asks here. */
  readonly extracts: boolean;
  private readonly makeReaders: (() => StatblockReaders) | null;

  constructor(private readonly deps: BookSessionsDeps) {
    this.makeReaders = deps.extracts === false ? null : deps.readers;
    this.extracts = this.makeReaders !== null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Calls `listener` with a book whose PDF its job found gone, or another PDF in its place. */
  onLost = (listener: (sha256: string) => void): (() => void) => {
    this.losses.add(listener);
    return () => this.losses.delete(listener);
  };

  /** The jobs as the resume pill lists them, the newest first. */
  getSnapshot = (): readonly SessionSummary[] => this.snapshot;

  get(sessionId: string): BookSession | null {
    return this.jobs.get(sessionId) ?? null;
  }

  /** Every job of this session. */
  all(): readonly BookSession[] {
    return [...this.jobs.values()];
  }

  /** The job of the book whose PDF has this hash, if this session has one. */
  forBook(sha256: string): BookSession | null {
    return [...this.jobs.values()].find((job) => job.sha256 === sha256) ?? null;
  }

  /**
   * Opens the PDF to see what it is: a job for every PDF with pages, one whose text may not be copied only to read
   * (`BookSession.extractable`); `null` for a file that cannot be opened, which `unopened` is told of, and for one whose
   * hash is not `sha256` where that is asked for. Once its PDF is open the rest runs in the book's life: a book this
   * session has a job for gets that job; else what was kept of it is read, its records are kept, and only then is its
   * job added. A forget of the book asked for after `ticket`, or the importer unloading, drops what has not started and
   * lets the PDF go.
   */
  async probe(fileName: string, source: BookSource, file: () => Promise<PdfFileInput | null>, sha256: string | null = null, ticket: Ticket = this.lives.ticket(), add: ProbeAdd | null = null): Promise<BookSession | null> {
    try {
      const { workers, books, missingFile } = this.deps;
      const unopened = add?.unopened ?? this.deps.unopened;
      const lost = (book: string): void => this.losses.forEach((listener) => listener(book));
      const opened = await openPdf({ workers, books, missingFile, unopened, lost, ...(add?.read ? { read: add.read } : {}), sampleText: this.extracts, stamp: (from) => this.stamp(from) }, fileName, source, file, sha256);
      if (!opened) return null;
      return await this.lives.run(opened.info.sha256, ticket, (hold) => this.opened(fileName, source, opened, hold, add?.collectionId ?? null), () => {
        opened.document.close();
        return null;
      });
    } catch (error: unknown) {
      if (!stoppedTask(error)) console.error('[Atlas Statblock Importer] The PDF could not be looked at', error);
      return null;
    }
  }

  /** The job of a book whose PDF opened, within the book's life: the job it has, else a new one once its records are kept. */
  private async opened(fileName: string, source: BookSource, opened: OpenedPdf, hold: Hold, collectionId: string | null): Promise<BookSession | null> {
    let document: PdfDocument | null = opened.document;
    try {
      // One job per book, which alone holds its PDF and writes its draft: the same PDF opened again, wherever from, shows that job.
      const live = this.forBook(opened.info.sha256);
      if (live) {
        await hold(this.deps.books.seen(opened.pdf));
        return live;
      }
      const kept = await readKept(this.deps.books, opened, hold, this.extracts);
      // Its entry is there before its job: the library never shows a book of this session that has none.
      await keepBook(this.deps.books, opened, kept, hold, collectionId);
      const job = this.add(this.jobOf(fileName, source, opened, kept));
      document = null;
      return job;
    } finally {
      document?.close();
    }
  }

  /** The book is forgotten: its job ends with its draft and reading. Run within the book's life, by the library's forget. */
  forget(sha256: string): Promise<void> {
    const job = this.forBook(sha256);
    return job ? this.discard(job.sessionId) : Promise.resolve();
  }

  /**
   * Reads the job's book again from its first page, past its kept reading, which the new reading
   * replaces as it goes. A book with a draft is not read again: its statblocks are the draft's.
   */
  readAgain(sessionId: string): void {
    this.jobs.get(sessionId)?.extract().readAgain();
  }

  /** Ends a job and forgets it with its book's draft and reading; the notes it wrote stay. Resolves once the draft is gone. */
  discard(sessionId: string): Promise<void> {
    const job = this.jobs.get(sessionId);
    const forgotten = job ? job.forget() : Promise.resolve();
    void job?.dispose();
    this.jobs.delete(sessionId);
    this.offs.get(sessionId)?.();
    this.offs.delete(sessionId);
    this.changed();
    return forgotten;
  }

  /** The importer unloads: no book's life goes on, and every job ends. Resolves once each has written what it holds. */
  dispose(): Promise<void> {
    this.lives.end();
    const ended = [...this.jobs.values()].map((job) => job.dispose());
    for (const off of this.offs.values()) off();
    this.jobs.clear();
    this.offs.clear();
    this.listeners.clear();
    this.losses.clear();
    return Promise.all(ended).then(() => undefined);
  }

  private jobOf(fileName: string, source: BookSource, { document, info, pdf }: OpenedPdf, { readable, keptReading, keptDraft, reader }: KeptBook): BookSession {
    const { books } = this.deps;
    const system = storedSystem(books, pdf, this.deps.lastSystem);
    const parts = {
      sessionId: newSessionId(),
      fileName,
      source,
      document,
      extractable: readable !== null,
      system,
      scannedFor: () => (readable === 'scan' ? this.statblockReaders().scan.template : null),
      atlas: this.deps.atlas,
      readerRecord: reader.record,
      readerFiles: books.readers,
      searchIndexFiles: books.searchIndexes,
      onClosed: () => books.flush(),
      ...(this.deps.shelf ? { shelf: this.deps.shelf } : {}),
    };
    if (!BUILD_EXTRACTS || !this.extracts) {
      // What a build that extracts kept of the book's reading stays on disk as it is; its draft keeps its statblocks.
      const { app, atlas, unnamed, unnamedToken } = this.deps;
      const tokens = (): TokenWork => new TokenWork({ app, document, pdf, draft: keptDraft, collectionId: books.entry(pdf.sha256)?.collectionId ?? null, drafts: books.drafts, atlas, unnamed, unnamedToken });
      return new BookSession({ ...parts, scannedFor: () => null, tokens, extracted: keptDraft !== null });
    }
    const extraction = (): Extraction => {
      const recognition = readable === 'scan' ? this.recognitionOf(document, info) : null;
      // A book only to read never reads its pages for statblocks: the scan reader stands in for the reader it lacks.
      const statblockReader = routedReader(readable ?? 'scan', this.statblockReaders(), recognition);
      const reading = new BookReading({ reader: statblockReader, files: books.readings, pdf, kept: keptReading });
      const { app, atlas, unnamed, unnamedToken } = this.deps;
      const bookCollection = (): string | null => books.entry(pdf.sha256)?.collectionId ?? null;
      return new Extraction({ app, document, pdf, reader: statblockReader, reading, extractable: readable !== null, draft: keptDraft, drafts: books.drafts, teachings: books.teachings, atlas, unnamed, unnamedToken, system, bookCollection, recognition });
    };
    return new BookSession({ ...parts, extraction, extracted: keptReading !== null || keptDraft !== null });
  }

  /** The readers, made the first time a book is read for statblocks; sessions that make tokens have none. */
  private statblockReaders(): StatblockReaders {
    if (!this.makeReaders) throw new Error('This build reads no statblocks.');
    return this.readers ??= this.makeReaders();
  }

  /** A scanned book's pages recognised by our recogniser, drawn by its own PDF workers. */
  private recognitionOf(document: PdfDocument, info: PdfDocInfo): BookRecognition | null {
    const { recogniser } = this.deps;
    if (!recogniser) return null;
    return new BookRecognition({
      sha256: info.sha256,
      pageCount: info.pageCount,
      pageWidth: (page) => info.pages[page]?.width ?? 1,
      files: this.deps.books.recognitions,
      pages: (signal, use) => document.readPages(signal, renderHelpers(), (pages) => use((page, width) => pages.renderGray(page, width))),
      recogniser,
    });
  }

  private stamp(source: BookSource): FileStamp | null {
    return source.kind === 'vault' ? this.deps.stampOf(source.path) : null;
  }

  private add(job: BookSession): BookSession {
    this.jobs.set(job.sessionId, job);
    this.offs.set(job.sessionId, job.subscribe(() => this.changed()));
    this.changed();
    return job;
  }

  private changed(): void {
    this.snapshot = [...this.jobs.values()].map(summaryOf).sort((a, b) => b.updatedAt - a.updatedAt);
    for (const listener of this.listeners) listener();
  }
}
