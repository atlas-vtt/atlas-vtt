import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { readBookBookmarks } from '../../src/plugin/bookBookmarks';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import type { BookSession } from '../../src/book/BookSession';
import type { ReaderRecord } from '../../src/read/readerTypes';
import { book } from '../scanJob/bookSaveSupport';
import { bookPdf } from '../scanJob/scanFixtures';
import { storeOn } from '../scanJob/scanJobFixtures';
import { bytes, noJobs, pdfVault } from '../library/librarySupport';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);
const SHA_C = 'c'.repeat(64);
const SHA_D = 'd'.repeat(64);

function recordOf(sha256: string, fileName: string, bookmarks: number[], bookmarkNames: Record<number, string>): ReaderRecord {
  return {
    version: 1,
    pdf: bookPdf(sha256, fileName, 50),
    page: 0,
    bookmarks,
    bookmarkNames,
    highlights: [],
  };
}

describe('readBookBookmarks', () => {
  it('reads live bookmarks from open sessions and stored reader records without opening PDFs, converts to 1-based pages, and sorts by book then page', async () => {
    const files = storeOn();
    await files.readers.write(recordOf(SHA_B, 'Bestiary.pdf', [11, 2], { 2: '  Goblin Warren  ' }));
    await files.readers.write(recordOf(SHA_A, 'Campaign.pdf', [0], { 0: 'Stale Disk Name' }));
    await files.readers.write(recordOf(SHA_C, 'Empty.pdf', [], {}));
    await files.drafts.write({ ...book(), pdf: bookPdf(SHA_D, 'DraftOnly.pdf', 10) });
    for (const sha of [SHA_A, SHA_B, SHA_C, SHA_D]) await files.covers.write(sha, bytes('png'));

    // Empty vault: none of the PDFs exist to be opened, proving bookmarks are read without touching PDFs.
    const vault = pdfVault({});
    const readPdf = vi.spyOn(vault, 'read');
    const coverOf = vi.fn(async (_sha: string, data: ArrayBuffer) => data);

    const liveStore = createStore<ReaderRecord>()(() => recordOf(SHA_A, 'Campaign.pdf', [22, 4], { 22: 'Sunken Shrine', 4: '   ' }));
    const openSession = { sha256: SHA_A, reader: { store: liveStore } } as unknown as BookSession;
    const sessions = noJobs([openSession]);

    const library = new BookLibrary({ books: files, covers: new Covers(files.covers), sessions: noJobs(), vault: () => vault, coverOf });
    await library.load();
    const readReader = vi.spyOn(files.readers, 'read');

    const result = await readBookBookmarks({ library, sessions, files });

    expect(result).toEqual([
      { bookId: SHA_A, page: 5, name: '' },
      { bookId: SHA_A, page: 23, name: 'Sunken Shrine' },
      { bookId: SHA_B, page: 3, name: 'Goblin Warren' },
      { bookId: SHA_B, page: 12, name: '' },
    ]);
    expect(readReader).not.toHaveBeenCalledWith(SHA_A);
    expect(readReader).toHaveBeenCalledWith(SHA_B);
    expect(readPdf).not.toHaveBeenCalled();
    expect(coverOf).not.toHaveBeenCalled();
  });

  it('awaits library.load() when called before BookLibrary has finished loading', async () => {
    const files = storeOn();
    await files.readers.write(recordOf(SHA_B, 'Bestiary.pdf', [4], { 4: 'Bridge' }));
    const vault = pdfVault({});
    const library = new BookLibrary({ books: files, covers: new Covers(files.covers), sessions: noJobs(), vault: () => vault, coverOf: vi.fn(async (_sha, data) => data) });
    expect(library.getSnapshot().loaded).toBe(false);

    const result = await readBookBookmarks({ library, sessions: noJobs(), files });
    expect(library.getSnapshot().loaded).toBe(true);
    expect(result).toEqual([{ bookId: SHA_B, page: 5, name: 'Bridge' }]);
  });
});
