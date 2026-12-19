import { App, TFile, type Plugin } from 'obsidian';
import type { AtlasSource, AtlasWatch } from '../../src/atlas/atlas';
import { bookProvider } from '../../src/atlas/bookProvider';
import { BookSync } from '../../src/atlas/bookSync';
import { BookSessions } from '../../src/book/BookSessions';
import type { PdfWorkers } from '../../src/book/pdfDocument';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import type { LibraryVault } from '../../src/library/libraryVault';
import type { FileStamp } from '../../src/library/knownPdfs';
import { Importer, type ImporterParts } from '../../src/plugin/Importer';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import type { BookStore } from '../../src/store/bookStore';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import type { WorkerRequest } from '../../src/worker/protocol';
import { memoryApp } from '../scanJob/scanFixtures';
import { fakeReader, fakeTextReader, memoryLastSystem, TEXTS } from '../scanJob/scanJobFixtures';
import { info } from './jobFixtures';

// The importer as `main.ts` puts it together, over a vault of PDFs whose bytes are their hashes, for the generated
// tests of the book sync and of a book's life.

export const PAGES = 8;

/** A PDF a worker was asked to open: the book it is, and whether its worker was let go. */
export interface OpenedPdf {
  readonly sha256: string;
  readonly client: PdfWorkerClient;
  released: boolean;
}

/** PDF workers whose opening of a PDF answers once `open` calls `answer`, with `pages` pages; a PDF's bytes are its hash. */
export function pdfWorkers(open: (sha256: string, answer: () => void) => void, pages: (sha256: string) => number = () => PAGES): PdfWorkers & { readonly opened: OpenedPdf[] } {
  const opened: OpenedPdf[] = [];
  return {
    opened,
    create: () => {
      const client = {
        start: () => undefined,
        dispose: () => undefined,
        call: (request: WorkerRequest) => {
          if (request.method !== 'open') return Promise.resolve({ width: 1, height: 1, bitmap: null, rgba: new Uint8ClampedArray(4) });
          const sha256 = new TextDecoder().decode(request.file as ArrayBuffer);
          opened.push({ sha256, client: client as unknown as PdfWorkerClient, released: false });
          return new Promise((resolve) => { open(sha256, () => resolve({ kind: 'opened', info: { ...info(pages(sha256)), sha256 } })); });
        },
      };
      return client as unknown as PdfWorkerClient;
    },
    release: (client) => {
      for (const each of opened) if (each.client === client) each.released = true;
    },
  };
}

export function bytes(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text);
  const data = new ArrayBuffer(encoded.length);
  new Uint8Array(data).set(encoded);
  return data;
}

/** A vault file as Obsidian hands it out. */
export function vaultFile(path: string): TFile {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return Object.assign(new TFile(), { path, name, basename: name.replace(/\.pdf$/, ''), extension: 'pdf' });
}

/** Obsidian with the vault's notes in memory and its PDFs (`pdfs`, hashes by path), whose bytes `read` hands out. */
export function pdfApp(pdfs: ReadonlyMap<string, string>, read: (path: string) => Promise<ArrayBuffer>): App {
  const app = new App();
  const notes = memoryApp().app;
  app.workspace = { on: () => ({}), offref: () => undefined, trigger: () => undefined } as unknown as App['workspace'];
  Object.assign(app, { ...notes, workspace: app.workspace });
  app.vault = Object.assign(Object.create(notes.vault) as App['vault'], {
    getFileByPath: (path: string) => (pdfs.has(path) ? vaultFile(path) : null),
    readBinary: (file: TFile) => read(file.path),
  });
  return app;
}

export interface RigParts {
  readonly app: App;
  readonly store: BookStore;
  readonly workers: PdfWorkers;
  readonly vault: LibraryVault;
  readonly atlas: AtlasSource & Pick<AtlasWatch, 'absence'>;
  readonly stampOf: (path: string) => FileStamp | null;
}

export interface ImporterRig {
  readonly sessions: BookSessions;
  readonly covers: Covers;
  readonly library: BookLibrary;
  readonly importer: Importer;
  readonly sync: BookSync;
}

/** The importer's parts over `parts`, wired as `main.ts` wires them; the sync is not started. */
export function importerRig({ app, store, workers, vault, atlas, stampOf }: RigParts): ImporterRig {
  const sessions = new BookSessions({
    app, workers, readers: () => ({ scan: fakeReader([]), text: fakeTextReader([]) }), books: store, atlas, stampOf, unopened: () => undefined, ...TEXTS, lastSystem: memoryLastSystem(),
  });
  const covers = new Covers(store.covers);
  const library = new BookLibrary({ books: store, covers, sessions, vault: () => vault, coverOf: async (_sha256, data) => data });
  sessions.onLost((sha256) => void library.lookAgain(sha256));
  const plugin = { app, manifest: { version: '1.0.0' } } as unknown as Plugin;
  const importer = new Importer(plugin, { sessions, library, covers, atlas, settings: {} as ImporterSettings } as ImporterParts);
  const sync = new BookSync({ library, coverPath: (sha256) => covers.path(sha256), atlas, provider: bookProvider(importer), names: importer.atlasNames });
  return { sessions, covers, library, importer, sync };
}
