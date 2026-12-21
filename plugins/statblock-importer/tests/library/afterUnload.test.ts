import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import { BookStore, WORKED_WRITE_EVERY_MS } from '../../src/store/bookStore';
import { book, pictures, save } from '../scanJob/bookSaveSupport';
import { memoryAdapter, memoryVault } from '../scanJob/scanFixtures';
import { PLUGIN_DIR } from '../scanJob/scanJobFixtures';
import { noJobs, pdfVault } from './librarySupport';

// At its unload the importer writes what was asked for before, the store last, and then nothing more: no write, and
// no wait on the clock to write.

beforeEach(() => {
  vi.stubGlobal('window', globalThis);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(WORKED_WRITE_EVERY_MS * 10);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A folder holding one saved book with notes in `Bestiary`, read and written once by an earlier session. */
async function earlierSession(): Promise<{ disk: ReturnType<typeof memoryAdapter>; sha256: string }> {
  const disk = memoryAdapter();
  const { draft } = await save(memoryVault(), book(), pictures().draw);
  const sha256 = 'a'.repeat(64);
  const earlier = new BookStore(disk, PLUGIN_DIR);
  await earlier.drafts.write({ ...draft, pdf: { ...draft.pdf, sha256 } });
  await earlier.load();
  return { disk, sha256 };
}

/** The library of a new session over `disk`, its folder not read yet. */
function libraryOn(disk: ReturnType<typeof memoryAdapter>): BookLibrary {
  const books = new BookStore(disk, PLUGIN_DIR);
  return new BookLibrary({ books, covers: new Covers(books.covers), sessions: noJobs(), vault: () => pdfVault({}), coverOf: async (_sha, data) => data });
}

const filesOf = (disk: ReturnType<typeof memoryAdapter>): Map<string, string> => new Map(disk.files);

/** The importer's folder once a while has gone by, and the timers still waiting. */
async function later(disk: ReturnType<typeof memoryAdapter>): Promise<[Map<string, string>, number]> {
  vi.setSystemTime(Date.now() + WORKED_WRITE_EVERY_MS * 3);
  await vi.advanceTimersByTimeAsync(WORKED_WRITE_EVERY_MS * 2);
  return [filesOf(disk), vi.getTimerCount()];
}

it('writes the time of a book worked on while the folder was read before it closes, and none of one worked on after, nor waits to', async () => {
  const { disk, sha256 } = await earlierSession();
  const read = disk.read.bind(disk);
  let readFolder = (): void => undefined;
  const folderRead = new Promise<void>((resolve) => {
    readFolder = resolve;
  });
  disk.read = async (path) => {
    await folderRead;
    return read(path);
  };
  const library = libraryOn(disk);
  const workedAt = Date.now() + 1_000;
  vi.setSystemTime(workedAt);
  library.worked(sha256);
  const closing = library.dispose(Promise.resolve());
  await vi.advanceTimersByTimeAsync(0);
  readFolder();
  await closing;
  const closed = filesOf(disk);
  expect((JSON.parse(closed.get(`${PLUGIN_DIR}/books.json`) ?? '{}') as { books: { workedAt: number }[] }).books.map((entry) => entry.workedAt)).toEqual([workedAt]);
  vi.setSystemTime(workedAt + 1_000);
  library.worked(sha256);
  expect(await later(disk)).toEqual([closed, 0]);
});

it('writes a file moved in the vault into every draft that records it before it closes, and no move after', async () => {
  const { disk, sha256 } = await earlierSession();
  const library = libraryOn(disk);
  const draftPath = `${PLUGIN_DIR}/drafts/${sha256}.json`;
  void library.moved('Bestiary', 'Lairs');
  await library.dispose(Promise.resolve());
  const moved = filesOf(disk);
  expect([moved.get(draftPath)?.includes('Bestiary/'), moved.get(draftPath)?.includes('Lairs/')]).toEqual([false, true]);
  await library.moved('Lairs', 'Dens');
  expect(await later(disk)).toEqual([moved, 0]);
});
