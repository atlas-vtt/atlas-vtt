import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BookSessions } from '../../src/book/BookSessions';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import { pdfVault } from '../library/librarySupport';
import type { PdfWorkers } from '../../src/book/pdfDocument';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import { WorkerTaskError, type WorkerRequest } from '../../src/worker/protocol';
import { memoryAdapter, memoryApp } from '../scanJob/scanFixtures';
import { atlasSource, fakeReader, fakeTextReader, memoryLastSystem, PLUGIN_DIR, storeOn, TEXTS } from '../scanJob/scanJobFixtures';
import { info } from '../support/jobFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const SHA = 'c'.repeat(64);
const PATH = 'Books/Deep Dwellers.pdf';

/** A session's jobs and its library over a vault holding the book's PDF, whose worker opens it only once the test lets it. */
function opening(): { jobs: BookSessions; library: BookLibrary; disk: ReturnType<typeof memoryAdapter>; answer: () => Promise<void>; released: () => number } {
  let answer: (() => void) | null = null;
  let released = 0;
  const client = {
    start: () => undefined,
    dispose: () => undefined,
    call: (request: WorkerRequest) => (request.method === 'open'
      ? new Promise((resolve) => { answer = () => resolve({ kind: 'opened', info: { ...info(8), sha256: SHA } }); })
      : Promise.resolve({ width: 1, height: 1, bitmap: null, rgba: new Uint8ClampedArray(4) })),
  } as unknown as PdfWorkerClient;
  const workers: PdfWorkers = { create: () => client, release: () => { released += 1; } };
  const disk = memoryAdapter();
  const books = storeOn(disk);
  const jobs = new BookSessions({
    app: memoryApp().app, workers, readers: () => ({ scan: fakeReader([]), text: fakeTextReader([]) }), books, atlas: atlasSource(),
    stampOf: (path) => (path === PATH ? { path, size: 1000, mtime: 1 } : null), unopened: () => undefined, ...TEXTS, lastSystem: memoryLastSystem(),
  });
  const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions: jobs, vault: () => pdfVault({}), coverOf: async (_sha, data) => data });
  // The worker is asked to open the PDF once its bytes are read.
  const answered = async (): Promise<void> => {
    await vi.waitFor(() => expect(answer).not.toBeNull());
    answer?.();
  };
  return { jobs, library, disk, answer: answered, released: () => released };
}

describe('a book forgotten while its PDF opens', () => {
  it('stays forgotten: the opening comes back to nothing, writes none of the book\'s files and lets its PDF go', async () => {
    const { jobs, library, disk, answer, released } = opening();
    const probing = jobs.probe('Deep Dwellers.pdf', { kind: 'vault', path: PATH }, () => Promise.resolve(new ArrayBuffer(4)), SHA);
    await library.forget(SHA);
    await answer();
    await expect(probing).resolves.toBeNull();
    expect([jobs.forBook(SHA), [...disk.files.keys()].filter((path) => path.startsWith(PLUGIN_DIR) && path.includes(SHA)), library.getSnapshot().books, released()]).toEqual([null, [], [], 1]);
  });

  it('opens anew when it is opened again after the forget', async () => {
    const { jobs, library, answer } = opening();
    await library.forget(SHA);
    const probing = jobs.probe('Deep Dwellers.pdf', { kind: 'vault', path: PATH }, () => Promise.resolve(new ArrayBuffer(4)), SHA);
    await answer();
    await expect(probing.then((job) => job?.sha256)).resolves.toBe(SHA);
    jobs.dispose();
  });
});

describe('an opening that does not come to a book', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Sessions over a worker whose opening of the PDF ends with `error`. */
  function failing(error: Error): BookSessions {
    const client = { start: () => undefined, dispose: () => undefined, call: () => Promise.reject(error) } as unknown as PdfWorkerClient;
    return new BookSessions({
      app: memoryApp().app, workers: { create: () => client, release: () => undefined }, readers: () => ({ scan: fakeReader([]), text: fakeTextReader([]) }), books: storeOn(memoryAdapter()), atlas: atlasSource(),
      stampOf: () => null, unopened: () => undefined, ...TEXTS, lastSystem: memoryLastSystem(),
    });
  }

  it('ends quietly when it was told to stop, its PDF reader closed as the importer unloads, and logs a real failure', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const open = (jobs: BookSessions): Promise<unknown> => jobs.probe('Deep Dwellers.pdf', { kind: 'vault', path: PATH }, () => Promise.resolve(new ArrayBuffer(4)), SHA);
    await expect(open(failing(new WorkerTaskError('disposed', 'The PDF reader was closed.')))).resolves.toBeNull();
    expect(logged).not.toHaveBeenCalled();
    await expect(open(failing(new WorkerTaskError('crashed', 'The PDF reader stopped.')))).resolves.toBeNull();
    expect(logged).toHaveBeenCalledTimes(1);
  });
});
