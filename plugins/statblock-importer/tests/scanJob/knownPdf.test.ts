import { beforeAll, describe, expect, it, vi } from 'vitest';
import { keepKnown, knownInfo, parseKnownPdf, type FileStamp } from '../../src/library/knownPdfs';
import type { WorkerClients } from '../../src/plugin/WorkerClients';
import { BookSessions } from '../../src/book/BookSessions';
import type { PdfDocInfo } from '../../src/source/pdfTypes';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import type { WorkerRequest } from '../../src/worker/protocol';
import type { BookStore } from '../../src/store/bookStore';
import { memoryApp } from './scanFixtures';
import { fakeReader, fakeTextReader, atlasSource, scanInfo, storeOn, TEXTS } from './scanJobFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const PATH = 'Books/Deep Dwellers.pdf';
const BOOK = { ...scanInfo(12), sha256: 'd'.repeat(64) };
const OTHER = { ...scanInfo(12), sha256: 'e'.repeat(64) };

/**
 * The importer's jobs over a vault holding one PDF at `PATH`: what lies there (`pdf`, as the worker finds it when it
 * hashes and samples it) and its stamp can change between opens. Every open request a worker got is kept.
 */
function vaultWithOnePdf(): { jobs: BookSessions; books: BookStore; opens: Extract<WorkerRequest, { method: 'open' }>[]; file: { pdf: PdfDocInfo; stamp: FileStamp } } {
  const file = { pdf: BOOK, stamp: { path: PATH, size: BOOK.byteLength, mtime: 1000 } };
  const opens: Extract<WorkerRequest, { method: 'open' }>[] = [];
  const client = (): PdfWorkerClient => ({
    call: (request: WorkerRequest) => {
      if (request.method !== 'open') return Promise.resolve({ width: 1, height: 1, bitmap: null, rgba: new Uint8ClampedArray(4) });
      opens.push(request);
      return Promise.resolve({ kind: 'opened', info: request.known ?? file.pdf });
    },
    start: () => undefined,
    dispose: () => undefined,
  }) as unknown as PdfWorkerClient;
  const workers = { create: client, release: () => undefined } as unknown as WorkerClients;
  const books = storeOn();
  const reader = fakeReader([]);
  const jobs = new BookSessions({
    app: memoryApp().app, workers, readers: () => ({ scan: reader, text: fakeTextReader([]) }), books, atlas: atlasSource(),
    stampOf: (path) => (path === file.stamp.path ? file.stamp : null), unopened: () => undefined, ...TEXTS,
  });
  return { jobs, books, opens, file };
}

const bytes = (): Promise<ArrayBuffer> => Promise.resolve(new ArrayBuffer(4));

describe('a book\'s PDF opened again', () => {
  it('opens on what was found the last time while its file is unchanged, and is hashed and sampled again once it changed', async () => {
    const { jobs, books, opens, file } = vaultWithOnePdf();
    const openBook = async (): Promise<void> => {
      const job = await jobs.probe('Deep Dwellers.pdf', { kind: 'vault', path: PATH }, bytes, BOOK.sha256);
      expect(job?.sha256).toBe(BOOK.sha256);
      await jobs.discard(job?.sessionId ?? '');
    };
    await openBook();
    expect(opens[0]?.known).toBeNull();
    expect((await books.pdfs.read(BOOK.sha256))?.file).toEqual(file.stamp);

    await openBook();
    expect(opens[1]?.known).toEqual(BOOK);

    // Synced again: same bytes, a new time. Opened in full, and kept under the new stamp.
    file.stamp = { ...file.stamp, mtime: 2000 };
    await openBook();
    expect(opens[2]?.known).toBeNull();
    await openBook();
    expect(opens[3]?.known).toEqual(BOOK);
  });

  it('renamed in the vault, opens on what was found the last time, without hashing and sampling it again', async () => {
    const { jobs, books, opens, file } = vaultWithOnePdf();
    const first = await jobs.probe('Deep Dwellers.pdf', { kind: 'vault', path: PATH }, bytes, BOOK.sha256);
    await jobs.discard(first?.sessionId ?? '');
    file.stamp = { ...file.stamp, path: 'Shelf/Dwellers.pdf' };
    await books.moved(BOOK.sha256, 'Shelf/Dwellers.pdf');
    expect((await jobs.probe('Dwellers.pdf', { kind: 'vault', path: 'Shelf/Dwellers.pdf' }, bytes, BOOK.sha256))?.sha256).toBe(BOOK.sha256);
    expect(opens.map((open) => open.known)).toEqual([null, BOOK]);
  });

  it('is not taken for the book once another PDF lies at its path', async () => {
    const { jobs, opens, file } = vaultWithOnePdf();
    const first = await jobs.probe('Deep Dwellers.pdf', { kind: 'vault', path: PATH }, bytes, BOOK.sha256);
    await jobs.discard(first?.sessionId ?? '');
    file.pdf = OTHER;
    file.stamp = { ...file.stamp, mtime: 3000 };
    expect(await jobs.probe('Deep Dwellers.pdf', { kind: 'vault', path: PATH }, bytes, BOOK.sha256)).toBeNull();
    expect(opens[1]?.known).toBeNull();
  });

  it('is opened again in its worker on what was found while unchanged, and refused once it became another PDF', async () => {
    const { jobs, opens, file } = vaultWithOnePdf();
    const job = await jobs.probe('Deep Dwellers.pdf', { kind: 'vault', path: PATH }, bytes, BOOK.sha256);
    if (!job) throw new Error('The book did not open.');
    job.rest();
    await job.document.pageImage(0, null, 1, new AbortController().signal);
    expect(opens.map((open) => open.known)).toEqual([null, BOOK]);

    job.rest();
    file.pdf = OTHER;
    file.stamp = { ...file.stamp, mtime: 4000 };
    await expect(job.document.pageImage(1, null, 1, new AbortController().signal)).rejects.toThrow(TEXTS.missingFile);
    expect(opens[2]?.known).toBeNull();
    await jobs.discard(job.sessionId);
  });
});

describe('a kept PDF summary', () => {
  const stamp = { path: PATH, size: BOOK.byteLength, mtime: 1000 };

  it('is taken only for the file it was made from', async () => {
    const { pdfs } = storeOn();
    await keepKnown(pdfs, stamp, BOOK);
    expect(await knownInfo(pdfs, BOOK.sha256, stamp)).toEqual(BOOK);
    for (const changed of [{ ...stamp, mtime: 1001 }, { ...stamp, size: 999 }, { ...stamp, path: 'Elsewhere.pdf' }, null]) expect(await knownInfo(pdfs, BOOK.sha256, changed)).toBeNull();
    expect(await knownInfo(pdfs, OTHER.sha256, stamp)).toBeNull();
  });

  it('is no summary when its file was not written by it, or names another size than its PDF', () => {
    const text = JSON.stringify({ version: 1, file: stamp, info: BOOK });
    expect(parseKnownPdf(text, BOOK.sha256)?.info).toEqual(BOOK);
    expect(parseKnownPdf(text, OTHER.sha256)).toBeNull();
    expect(parseKnownPdf(JSON.stringify({ version: 1, file: { ...stamp, size: 5 }, info: BOOK }), BOOK.sha256)).toBeNull();
    expect(parseKnownPdf(JSON.stringify({ version: 1, file: stamp, info: { ...BOOK, pages: BOOK.pages.slice(1) } }), BOOK.sha256)).toBeNull();
    expect(parseKnownPdf(JSON.stringify({ version: 1, file: stamp, info: { ...BOOK, textCoverage: { kind: 'most' } } }), BOOK.sha256)).toBeNull();
    expect(parseKnownPdf('{', BOOK.sha256)).toBeNull();
  });

  it('is looked at anew where it found no text before fonts that say none of their letters were told apart', () => {
    const { unlettered: _, ...older } = BOOK.textCoverage;
    expect(parseKnownPdf(JSON.stringify({ version: 1, file: stamp, info: { ...BOOK, textCoverage: older } }), BOOK.sha256)?.info.textCoverage.sampled).toEqual([]);
    expect(parseKnownPdf(JSON.stringify({ version: 1, file: stamp, info: { ...BOOK, textCoverage: { ...older, withText: [0], kind: 'some' } } }), BOOK.sha256)?.info.textCoverage.sampled).toEqual(BOOK.textCoverage.sampled);
  });
});
