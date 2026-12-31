import type { App } from 'obsidian';
import { usableTemplates, type Atlas, type AtlasAbsence, type AtlasSource } from '../../src/atlas/atlas';
import type { TemplateSummary } from '../../src/atlas/atlasLibrary';
import { readVaultTemplates, templatesFrom } from '../../src/atlas/vaultTemplates';
import type { Rect } from '../../src/geometry/rect';
import { draftPdfOf, type DraftPdf } from '../../src/book/pdfRecord';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { BookReading } from '../../src/scanJob/reading/bookReading';
import type { KeptReading } from '../../src/scanJob/reading/keptReading';
import { Extraction, type ExtractionDeps } from '../../src/extract/Extraction';
import { BookRecognition } from '../../src/scanJob/recognition/bookRecognition';
import { storedSystem, type SystemChoice, type SystemMemory } from '../../src/extract/bookSystem';
import { BookSession } from '../../src/book/BookSession';
import type { BookFiles } from '../../src/store/bookFiles';
import { BookStore } from '../../src/store/bookStore';
import { newReaderRecord } from '../../src/read/readerRecord';
import type { ReaderRecord } from '../../src/read/readerTypes';
import type { ExtractionState } from '../../src/extract/extractionState';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { routedReader, type RoutedReader } from '../../src/scanJob/reading/readingRoute';
import type { BoxReading, ReaderStamp, ScanStatblockReader, TextStatblockReader } from '../../src/scanJob/reading/statblockReader';
import type { PdfDocInfo } from '../../src/source/pdfTypes';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import type { WorkerRequest } from '../../src/worker/protocol';
import { fakeDocument, type FakeDocument } from '../support/fakeDocument';
import { info } from '../support/jobFixtures';
import { memoryAdapter, memoryApp } from './scanFixtures';

/** Stand-ins for a scan job's worker, reader and Atlas, a job made of them, and a wait for the job to reach a state. */

export const TEXTS = { unnamed: 'Unnamed statblock', unnamedToken: 'Token', missingFile: 'The PDF is no longer where it was.' };
export const PLUGIN_DIR = '.obsidian/plugins/atlas-books';
export const DRAFTS = `${PLUGIN_DIR}/drafts`;
export const READINGS = `${PLUGIN_DIR}/readings`;
export const READER = `${PLUGIN_DIR}/reader`;
export const PDFS = `${PLUGIN_DIR}/pdfs`;

/** The books' files on `disk`, a disk of their own where none is given. */
export function storeOn(disk: ReturnType<typeof memoryAdapter> = memoryAdapter()): BookStore {
  return new BookStore(disk, PLUGIN_DIR);
}

/** A scanned book's summary: pages, none with visible text. */
export function scanInfo(pages: number): PdfDocInfo {
  const book = info(pages);
  return { ...book, textCoverage: { sampled: book.textCoverage.sampled, withText: [], kind: 'none', unlettered: [] } };
}

export interface FakeClient {
  readonly client: PdfWorkerClient;
  readonly requests: WorkerRequest['method'][];
  disposed: boolean;
}

/** A PDF worker that opens every file as `opened` and answers renders with a pixel. */
export function fakeClient(opened: PdfDocInfo): FakeClient {
  const requests: WorkerRequest['method'][] = [];
  const fake: FakeClient = {
    requests,
    disposed: false,
    client: {
      call: (request: WorkerRequest) => {
        requests.push(request.method);
        if (request.method === 'open') return Promise.resolve({ kind: 'opened', info: opened });
        return Promise.resolve({ width: 1, height: 1, bitmap: null, rgba: new Uint8ClampedArray(4) });
      },
      start: () => undefined,
      dispose: () => {
        fake.disposed = true;
      },
    } as unknown as PdfWorkerClient,
  };
  return fake;
}

/** Where Atlas lists templates (`listed`), and the vault they are read from (`app`; only the built-ins without one). */
export interface TemplatePlaces {
  readonly app?: App;
  readonly listed?: readonly TemplateSummary[] | null;
}

/** Atlas held in memory: away unless a test hands one in, and set anew as a test makes it come and go. */
export function atlasSource(atlas: Atlas | null = null, { app, listed = null }: TemplatePlaces = {}): AtlasSource & { absence: () => AtlasAbsence; set: (next: Atlas | null) => void } {
  let current = atlas;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    absence: () => (current ? 'older' : 'missing'),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    templates: async () => usableTemplates(current ? listed : null, app ? await readVaultTemplates(app) : templatesFrom([])),
    set: (next) => {
      current = next;
      for (const listener of listeners) listener();
    },
  };
}

/** What a box drawn by hand reads as: nothing, unless a test says otherwise. */
export type BoxAnswer = (page: number, rect: Rect) => Promise<BoxReading>;

const NOTHING_READ: BoxAnswer = () => Promise.resolve({ fields: {}, doubts: [] });

/** What a fake reader was asked: how often it read, and the pages it came to. */
export interface ReaderLog {
  reads: number;
  readonly pages: number[];
}

/**
 * A reader that finds the statblocks given on their pages; `gate` holds it before the page named,
 * `box` answers for a box drawn by hand. It hands out a checkpoint after each page, and goes on from
 * one with the statblocks of the pages before it, as the scan reader does from its boxes.
 */
export function fakeReader(statblocks: readonly ReadStatblock[], gate?: { page: number; wait: Promise<void> }, box: BoxAnswer = NOTHING_READ, log: ReaderLog = { reads: 0, pages: [] }): ScanStatblockReader {
  const outcome = (found: readonly ReadStatblock[], complete: boolean): Awaited<ReturnType<ScanStatblockReader['read']>> => ({ reader: SCAN_STAMP, template: FIVE_E, statblocks: found, complete });
  return {
    version: 1,
    template: FIVE_E,
    readBox: (_pages, page, rect) => box(page, rect),
    read: async (pages, signal, progress, from) => {
      log.reads++;
      const first = from?.nextPage ?? 0;
      const found: ReadStatblock[] = statblocks.filter((statblock) => statblock.page < first);
      for (let page = first; page < pages.pageCount(); page++) {
        if (gate?.page === page) await gate.wait;
        if (signal.aborted) return outcome(found, false);
        progress.onPage(page);
        log.pages.push(page);
        const here = statblocks.filter((statblock) => statblock.page === page);
        if (here.length > 0) {
          found.push(...here);
          progress.onFound(page, here);
        }
        const nextPage = page + 1;
        progress.onPageDone?.(() => ({ nextPage, boxes: [], vocabulary: [], widths: [] }));
      }
      return outcome(found, true);
    },
  };
}

const FIVE_E = 'builtin:5e-2024-monster';
const SCAN_STAMP: ReaderStamp = { reader: 'scan', version: 1 };

/** A text reader that reads the statblocks given in one go, keyed for `template`; `null` (no layout it knows) where none are given. */
export function fakeTextReader(statblocks: readonly ReadStatblock[], log: ReaderLog = { reads: 0, pages: [] }, template: string | null = 'builtin:cairn-creature'): TextStatblockReader {
  return {
    version: 1,
    read: (pages, _signal, progress) => {
      log.reads++;
      for (let page = 0; page < pages.pageCount(); page++) progress.onPage(page);
      return Promise.resolve(statblocks.length > 0 ? { reader: { reader: 'text', version: 1 }, template, statblocks, complete: true } : null);
    },
    teach: () => Promise.reject(new Error('This reader teaches nothing.')),
  };
}

/** The route of a scanned book over a fake scan reader. */
export function scanRoute(scan: ScanStatblockReader): RoutedReader {
  return routedReader('scan', { scan, text: fakeTextReader([]) });
}

export function settled(extraction: Pick<Extraction, 'store'>, done: (state: ExtractionState) => boolean): Promise<ExtractionState> {
  const { store } = extraction;
  return new Promise((resolve) => {
    if (done(store.getState())) resolve(store.getState());
    else {
      const off = store.subscribe((state) => {
        if (!done(state)) return;
        off();
        resolve(state);
      });
    }
  });
}

/** The scanned book is read and open, and the user has drawn a box around each of `statblocks`: their ids, in that order. */
export async function drawnOn(extraction: Extraction, statblocks: readonly ReadStatblock[]): Promise<string[]> {
  extraction.goOn();
  await settled(extraction, ({ step }) => step === 'book');
  const ids = statblocks.map(({ page, rect }) => extraction.frames.box({ page, rect }) ?? '');
  await settled(extraction, ({ adding }) => adding.length === 0);
  return ids;
}

export interface MadeExtraction {
  readonly extraction: Extraction;
  readonly vault: ReturnType<typeof memoryApp>;
  readonly document: FakeDocument;
  readonly books: BookStore;
  readonly drafts: BookFiles<BookDraft>;
  readonly readings: BookFiles<KeptReading>;
  /** The disk the drafts and readings are written to. */
  readonly disk: ReturnType<typeof memoryAdapter>;
  readonly log: ReaderLog;
}

export interface ExtractionOptions {
  readonly files?: Parameters<typeof memoryApp>[0];
  readonly gate?: { page: number; wait: Promise<void> };
  readonly box?: BoxAnswer;
  readonly atlas?: Atlas | null;
  /** The book's draft: the extraction opens on it, as it was left. */
  readonly draft?: BookDraft;
  /** The book's reading as an earlier session kept it. */
  readonly kept?: KeptReading | null;
  /** How long the reading goes between keeping what it read so far. */
  readonly keepEveryMs?: number;
  /** The PDF's hash, where a test opens more than one book. */
  readonly sha256?: string;
  /** A book with text, taught by this step: its reader reads it by its text. */
  readonly teach?: TextStatblockReader['teach'];
  /** The plugin's folder as an earlier session left it. */
  readonly disk?: ReturnType<typeof memoryAdapter>;
  /** The game system the user chose for the book. */
  readonly system?: SystemChoice;
  /** The book's text reader: the book is one with text, read on the text route. */
  readonly text?: TextStatblockReader;
  /** A scanned book whose pages our recogniser reads at once, as blank, and which this step teaches. */
  readonly recognise?: TextStatblockReader['teach'];
}

/** The book's game system as its entry keeps it, `own` before the user chooses another. */
function systemMemory(books: BookStore, pdf: DraftPdf, own: SystemChoice | undefined): SystemMemory {
  const stored = storedSystem(books, pdf);
  return { chosen: () => stored.chosen() ?? own, choose: stored.choose };
}

const SOURCE = { kind: 'vault', path: 'Books/Deep Dwellers.pdf' } as const;

/** A scanned book's pages recognised at once, each blank. */
function blankRecognition(books: BookStore, info: PdfDocInfo): BookRecognition {
  return new BookRecognition({
    sha256: info.sha256,
    pageCount: info.pageCount,
    pageWidth: () => 100,
    files: books.recognitions,
    pages: (_signal, use) => use((_page, width) => Promise.resolve({ width, height: 1, data: new Uint8Array(width).fill(255) })),
    recogniser: () => ({ reader: { recognisePage: () => Promise.resolve([]) }, size: 1, dispose: () => Promise.resolve() }),
  });
}

/** What an extraction of a book over a vault in memory is made of, whose reader finds the statblocks given on their pages. */
function extractionParts(statblocks: readonly ReadStatblock[], pages: number, { files = {}, gate, box, atlas = null, draft, kept = null, keepEveryMs, sha256, teach, disk = memoryAdapter(), system, text, recognise }: ExtractionOptions): Omit<MadeExtraction, 'extraction'> & { readonly deps: ExtractionDeps } {
  const document = fakeDocument(sha256 ? { ...scanInfo(pages), sha256 } : scanInfo(pages));
  const vault = memoryApp(files);
  const books = storeOn(disk);
  const log: ReaderLog = { reads: 0, pages: [] };
  const scan = fakeReader(statblocks, gate, box, log);
  const recognition = recognise ? blankRecognition(books, document.info) : null;
  const reader = text ? routedReader('text', { scan, text }) : recognise ? routedReader('scan', { scan, text: { ...fakeTextReader([], log), teach: recognise } }, recognition) : teach ? routedReader('text', { scan, text: { ...fakeTextReader(statblocks, log), teach } }) : scanRoute(scan);
  const pdf = draftPdfOf(document.info, 'Deep Dwellers.pdf', SOURCE);
  const reading = new BookReading({ reader, files: books.readings, pdf, kept, ...(keepEveryMs === undefined ? {} : { keepEveryMs }) });
  const deps: ExtractionDeps = {
    app: vault.app, document, pdf, reader, reading, extractable: true, draft: draft ?? null, drafts: books.drafts, teachings: books.teachings, origins: books.origins,
    atlas: atlasSource(atlas, { app: vault.app }), renderHelpers: 0, ...TEXTS, system: systemMemory(books, pdf, system),
    bookCollection: () => books.entry(pdf.sha256)?.collectionId ?? null, recognition,
  };
  return { deps, vault, document, books, drafts: books.drafts, readings: books.readings, disk, log };
}

/** The extraction of a book over a vault in memory, whose reader finds the statblocks given on their pages. */
export function makeExtraction(statblocks: readonly ReadStatblock[], pages: number, options: ExtractionOptions = {}): MadeExtraction {
  const { deps, ...made } = extractionParts(statblocks, pages, options);
  return { ...made, extraction: new Extraction(deps) };
}

export interface MadeJob extends Omit<MadeExtraction, 'extraction'> {
  readonly job: BookSession;
  readonly readerRecords: BookFiles<ReaderRecord>;
  /** How many extractions the session made. */
  readonly extractions: () => number;
}

/**
 * A book open in a session, its extraction made as `makeExtraction` makes one: at once for a book with a draft or a
 * kept reading, else when Extract mode asks for it. `record` is its reader record as its file held it.
 */
export function makeJob(statblocks: readonly ReadStatblock[], pages: number, { record, ...options }: ExtractionOptions & { readonly record?: ReaderRecord } = {}): MadeJob {
  const { deps, ...made } = extractionParts(statblocks, pages, options);
  const { document, books } = made;
  const extracted = options.draft !== undefined || (options.kept ?? null) !== null;
  let extractions = 0;
  const job = new BookSession({
    sessionId: 'scan-1', fileName: 'Deep Dwellers.pdf', source: SOURCE, document, extractable: true, atlas: deps.atlas, system: deps.system, scannedFor: () => (options.teach ? null : FIVE_E),
    readerRecord: record ?? newReaderRecord(deps.pdf),
    readerFiles: books.readers,
    extraction: () => {
      extractions++;
      return new Extraction(deps);
    },
    extracted,
  });
  return { ...made, job, readerRecords: books.readers, extractions: () => extractions };
}
