// @vitest-environment jsdom
import { TFile, type Plugin } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BookSessions } from '../../src/book/BookSessions';
import type { PdfWorkers } from '../../src/book/pdfDocument';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import { sha256Hex } from '../../src/library/pdfLocator';
import { Importer, type ImporterParts } from '../../src/plugin/Importer';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import type { WorkerRequest } from '../../src/worker/protocol';
import { bytes, pdfVault } from '../library/librarySupport';
import { atlasWith, memoryApp } from '../scanJob/scanFixtures';
import { atlasSource, memoryLastSystem, storeOn, TEXTS } from '../scanJob/scanJobFixtures';
import { info } from '../support/jobFixtures';
import { pdfApp } from '../support/importerRig';
import { unloadAfterTest } from '../support/unloadAfterTest';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Two PDFs of one size, told apart by their hashes as a worker finds them. */
const A = 'a'.repeat(1000);
const B = 'b'.repeat(1000);

/** PDF workers that open a PDF as the PDF its bytes hash to. */
function hashingWorkers(): PdfWorkers {
  return {
    create: () => ({
      start: () => undefined,
      dispose: () => undefined,
      call: async (request: WorkerRequest) => {
        if (request.method === 'open') {
          const data = request.file instanceof Blob ? await request.file.arrayBuffer() : (request.file as ArrayBuffer);
          return { kind: 'opened', info: { ...info(6), byteLength: 1000, sha256: await sha256Hex(data) } };
        }
        if (request.method === 'reader-page') return { lines: [], links: [], toPage: null };
        return { width: 1, height: 1, bitmap: null, rgba: new Uint8ClampedArray(4) };
      },
    }) as unknown as PdfWorkerClient,
    release: () => undefined,
  };
}

/** The importer of a build that extracts no statblocks over a vault whose PDFs the test moves, deletes and puts back. */
async function importerOver(files: Record<string, string>) {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const pdfs = new Map(Object.entries(files));
  const vault = pdfVault(files);
  const app = pdfApp(pdfs, async (path) => bytes(pdfs.get(path) ?? ''));
  const books = storeOn();
  const atlas = atlasSource(atlasWith({ views: { overlayHost: async () => null } }), { app: memoryApp().app });
  const sessions = new BookSessions({ app, workers: hashingWorkers(), ...TEXTS, books, atlas, stampOf: () => null, unopened: () => undefined, lastSystem: memoryLastSystem(), extracts: false });
  const covers = new Covers(books.covers);
  const library = new BookLibrary({ books, covers, sessions, vault: () => vault, coverOf: async (_sha, data) => data });
  await library.load();
  const importer = unloadAfterTest(new Importer({ app, manifest: { version: '1.0.0' } } as unknown as Plugin, { sessions, library, covers, atlas, settings: {} } as unknown as ImporterParts), library, sessions);
  const shown = vi.spyOn(importer, 'showBook').mockResolvedValue(undefined);
  const fileAt = (path: string): TFile => Object.assign(new TFile(), { path, name: path.slice(path.lastIndexOf('/') + 1), basename: '', extension: 'pdf' });
  const move = (from: string, to: string): void => {
    pdfs.set(to, pdfs.get(from) ?? '');
    pdfs.delete(from);
    vault.move(from, to);
  };
  const remove = (path: string): void => {
    pdfs.delete(path);
    vault.remove(path);
  };
  const put = (path: string, content: string): void => {
    pdfs.set(path, content);
    vault.add(path, content);
  };
  const placeOf = (sha256: string): unknown => library.getSnapshot().books.find((book) => book.sha256 === sha256)?.pdf;
  return { importer, sessions, books, shown, fileAt, move, remove, put, placeOf };
}

describe('a book open while its PDF moves', () => {
  it('is not what a different PDF put at its old place opens, nor what that PDF adds to a collection, which it does not open', async () => {
    const [a, b] = [await sha256Hex(bytes(A)), await sha256Hex(bytes(B))];
    const world = await importerOver({ 'Books/Book.pdf': A });
    await world.importer.openVaultPdf(world.fileAt('Books/Book.pdf'));
    world.move('Books/Book.pdf', 'Shelf/Book.pdf');
    await vi.waitFor(() => expect(world.placeOf(a)).toEqual({ kind: 'vault', path: 'Shelf/Book.pdf' }));
    world.put('Books/Book.pdf', B);
    await world.importer.openVaultPdf(world.fileAt('Books/Book.pdf'));
    await world.importer.addBook(world.fileAt('Books/Book.pdf'), 'c2');
    expect([world.shown.mock.calls.map(([sha]) => sha), world.sessions.forBook(b) !== null, world.books.entry(a)?.collectionId ?? null, world.books.entry(b)?.collectionId]).toEqual([[a, b], true, null, 'c2']);
  });

  it('shows its book again when its PDF, deleted from the vault, is handed in from the computer, and reads its pages from there', async () => {
    const a = await sha256Hex(bytes(A));
    const world = await importerOver({ 'Books/Book.pdf': A });
    await world.importer.openVaultPdf(world.fileAt('Books/Book.pdf'));
    const job = world.sessions.forBook(a);
    job?.document.rest();
    world.remove('Books/Book.pdf');
    await vi.waitFor(() => expect(world.placeOf(a)).toMatchObject({ kind: 'missing' }));
    // jsdom's files read no bytes of their own.
    await world.importer.openFiles([Object.assign(new File([A], 'Book.pdf', { type: 'application/pdf' }), { arrayBuffer: async () => bytes(A) })]);
    expect(world.placeOf(a)).toEqual({ kind: 'session' });
    await expect(job?.document.readerPage(0)).resolves.toMatchObject({ lines: [] });
  });

  it('reads its pages from where its PDF was put back after its worker rested', async () => {
    const a = await sha256Hex(bytes(A));
    const world = await importerOver({ 'Books/Book.pdf': A });
    await world.importer.openVaultPdf(world.fileAt('Books/Book.pdf'));
    const job = world.sessions.forBook(a);
    job?.document.rest();
    world.remove('Books/Book.pdf');
    await vi.waitFor(() => expect(world.placeOf(a)).toMatchObject({ kind: 'missing' }));
    world.put('Elsewhere/Copy.pdf', A);
    await vi.waitFor(() => expect(world.placeOf(a)).toEqual({ kind: 'vault', path: 'Elsewhere/Copy.pdf' }));
    await expect(job?.document.readerPage(0)).resolves.toMatchObject({ lines: [] });
  });
});
