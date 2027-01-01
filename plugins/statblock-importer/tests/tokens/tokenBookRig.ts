import type { App } from 'obsidian';
import { vi } from 'vitest';
import type { TokenLibrary } from '../../src/atlas/atlasLibrary';
import type { AtlasMaps } from '../../src/atlas/atlasMaps';
import type { AtlasPlayerView } from '../../src/atlas/atlasPlayerView';
import type { AtlasAssetManager } from '../../src/atlas/atlasViews';
import type { AtlasBooks } from '../../src/atlas/atlasBooks';
import type { Crop } from '../../src/scanJob/book/bookDraft';
import type { BookSession } from '../../src/book/BookSession';
import { BookSessions } from '../../src/book/BookSessions';
import type { PdfWorkers } from '../../src/book/pdfDocument';
import type { CutClient } from '../../src/cutOut/work/CutClient';
import type { BookStore } from '../../src/store/bookStore';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import type { WorkerMethod, WorkerRequest } from '../../src/worker/protocol';
import { atlasWith, memoryAdapter, memoryApp, tokenLibrary, type LibraryStandIn, type MemoryApp } from '../scanJob/scanFixtures';
import { atlasSource, storeOn, TEXTS } from '../scanJob/scanJobFixtures';
import { info, SHA } from '../support/jobFixtures';
import { unloadAfterTest } from '../support/unloadAfterTest';

/** `text` as the bytes of a file. */
export function bytesOf(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text);
  const data = new ArrayBuffer(encoded.length);
  new Uint8Array(data).set(encoded);
  return data;
}

/** The book's PDF, in the vault. */
export const BOOK_PATH = 'Books/Deep Dwellers.pdf';
export const PAGES = 6;

/** Every page a white pixel; the reader's pages without text or links; the text layer empty. */
function answer(request: WorkerRequest): unknown {
  switch (request.method) {
    // A PDF's bytes are its hash.
    case 'open': return { kind: 'opened', info: { ...info(PAGES), sha256: new TextDecoder().decode(request.file as ArrayBuffer) } };
    case 'render': return { width: 1, height: 1, bitmap: null, rgba: new Uint8ClampedArray([255, 255, 255, 255]) };
    case 'reader-page': return { lines: [], links: [], toPage: null };
    case 'scan-layer': return [];
    default: throw new Error(`The worker in memory does not answer ${request.method}.`);
  }
}

/** PDF workers that answer as `answer` does, and note every method a book asks of them. */
function recordingWorkers(asked: WorkerMethod[]): PdfWorkers {
  return {
    create: () => ({
      start: () => undefined,
      dispose: () => undefined,
      call: (request: WorkerRequest) => {
        asked.push(request.method);
        return Promise.resolve(answer(request));
      },
    }) as unknown as PdfWorkerClient,
    release: () => undefined,
  };
}

export interface TokenBookRig extends OpenedBook {
  readonly vault: MemoryApp;
  readonly library: LibraryStandIn;
}

/** What a book is opened over: Atlas's library and the vault, the plugin's folder, and which PDF. */
export interface BookPlace {
  readonly library: TokenLibrary | null;
  readonly app: App;
  readonly disk?: ReturnType<typeof memoryAdapter>;
  readonly sha?: string;
  readonly path?: string;
  /** A page square's picture, as text; the same few bytes for every square where not given. */
  readonly picture?: (crop: Crop) => string;
  /** Atlas's player view, where it has one. */
  readonly playerView?: AtlasPlayerView | null;
  /** Atlas's library maps API, where it has one. */
  readonly libraryMaps?: AtlasMaps | null;
  /** Atlas's asset manager, where the test holds one. */
  readonly assetManager?: AtlasAssetManager | null;
  /** Atlas's library's books, which name the book as the GM renamed it there. */
  readonly books?: AtlasBooks | null;
  /** The book is new, added to this collection as Atlas's Books tab adds it, and not opened since. */
  readonly addedTo?: string;
  /** Cuts the figures out of the book's squares; nothing does by default. */
  readonly cutter?: Pick<CutClient, 'ask' | 'point'>;
}

export interface OpenedBook {
  readonly sessions: BookSessions;
  readonly job: BookSession;
  readonly books: BookStore;
  readonly disk: ReturnType<typeof memoryAdapter>;
  /** Every method the book's PDF workers were asked for, in order. */
  readonly asked: readonly WorkerMethod[];
}

/** A page square's picture that tells the square: its page and corners. */
export function squarePicture({ page, rect }: Crop): string {
  return `square ${page} ${rect.join(' ')}`;
}

/** A book opened as the importer of a build that extracts no statblocks opens it (`BookSessions.probe`), over `place`. */
export async function openBook({ library, app, disk = memoryAdapter(), sha = SHA, path = BOOK_PATH, picture = () => 'square', playerView = null, libraryMaps = null, assetManager = null, books: atlasBooks = null, addedTo, cutter }: BookPlace): Promise<OpenedBook> {
  const asked: WorkerMethod[] = [];
  const books = storeOn(disk);
  const sessions = new BookSessions({
    app, workers: recordingWorkers(asked), ...TEXTS, books, atlas: atlasSource(atlasWith({ tokens: library, playerView, libraryMaps, assetManager, books: atlasBooks }), { app }),
    stampOf: () => null, unopened: () => undefined, extracts: false, ...(cutter ? { cutter } : {}),
  });
  // A mark or a draft's change waits for its save on Node's clock, which outlives the test's page.
  unloadAfterTest(sessions);
  const job = await sessions.probe(path.slice(path.lastIndexOf('/') + 1), { kind: 'vault', path }, () => Promise.resolve(bytesOf(sha)), sha, sessions.lives.ticket(), addedTo === undefined ? null : { collectionId: addedTo });
  if (!job) throw new Error('The book did not open.');
  vi.spyOn(job.document, 'picture').mockImplementation((page, rect) => Promise.resolve(bytesOf(picture({ page, rect }))));
  return { sessions, job, books, disk, asked };
}

/**
 * The book at `BOOK_PATH` over a vault and a plugin folder in memory (`disk`, as an earlier session may have left it) and
 * an Atlas whose library holds the collection Monsters.
 */
export async function openTokenBook(disk = memoryAdapter()): Promise<TokenBookRig> {
  const vault = memoryApp();
  const library = tokenLibrary();
  return { ...await openBook({ library, app: vault.app, disk }), vault, library };
}
