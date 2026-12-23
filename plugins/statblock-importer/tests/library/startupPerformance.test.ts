import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PROVIDER_ID } from '../../src/atlas/bookProvider';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import { FolderWatch, SETTLE_MS } from '../../src/library/folderWatch';
import { keepKnown, knownInfo } from '../../src/library/knownPdfs';
import { BookReader } from '../../src/read/BookReader';
import { newReaderRecord } from '../../src/read/readerRecord';
import { BookStore } from '../../src/store/bookStore';
import { atlasBooks, book, libraryOf, syncWithProvider, withBooks } from '../atlas/bookSyncSupport';
import { bookPdf, memoryAdapter } from '../scanJob/scanFixtures';
import { atlasSource, PLUGIN_DIR, scanInfo } from '../scanJob/scanJobFixtures';
import { bytes, noJobs, pdfVault } from './librarySupport';
import { settingsWith, watchVaultStandIn } from './watchSupport';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.useRealTimers();
});

const BOOK_COUNT = 100;
const sha = (index: number): string => index.toString(16).padStart(64, '0');

interface AdapterCounts {
  exists: number;
  existsDir: number;
  read: number;
  write: number;
  writeBinary: number;
  rename: number;
  remove: number;
  mkdir: number;
  list: number;
  stat: number;
  catalogueWrites: number;
  readerWrites: number;
  pdfReads: number;
}

function instrumentAdapter(disk: ReturnType<typeof memoryAdapter>, dir: string): { counts: AdapterCounts; reset: () => void } {
  const counts: AdapterCounts = {
    exists: 0, existsDir: 0, read: 0, write: 0, writeBinary: 0, rename: 0, remove: 0, mkdir: 0, list: 0, stat: 0,
    catalogueWrites: 0, readerWrites: 0, pdfReads: 0,
  };
  const orig = {
    exists: disk.exists.bind(disk),
    read: disk.read.bind(disk),
    write: disk.write.bind(disk),
    writeBinary: disk.writeBinary.bind(disk),
    rename: disk.rename.bind(disk),
    remove: disk.remove.bind(disk),
    mkdir: disk.mkdir.bind(disk),
    list: disk.list.bind(disk),
    stat: disk.stat.bind(disk),
  };
  disk.exists = (path) => {
    counts.exists += 1;
    if (!path.endsWith('.json') && !path.endsWith('.tmp') && !path.endsWith('.png')) counts.existsDir += 1;
    return orig.exists(path);
  };
  disk.read = (path) => {
    counts.read += 1;
    if (path.includes('/pdfs/')) counts.pdfReads += 1;
    return orig.read(path);
  };
  disk.write = (path, data) => {
    counts.write += 1;
    if (path.startsWith(`${dir}/books.json`)) counts.catalogueWrites += 1;
    if (path.includes('/reader/')) counts.readerWrites += 1;
    return orig.write(path, data);
  };
  disk.writeBinary = (path, data) => {
    counts.writeBinary += 1;
    return orig.writeBinary(path, data);
  };
  disk.rename = (from, to) => {
    counts.rename += 1;
    return orig.rename(from, to);
  };
  disk.remove = (path) => {
    counts.remove += 1;
    return orig.remove(path);
  };
  disk.mkdir = (path) => {
    counts.mkdir += 1;
    return orig.mkdir(path);
  };
  disk.list = (path) => {
    counts.list += 1;
    return orig.list(path);
  };
  disk.stat = (path) => {
    counts.stat += 1;
    return orig.stat(path);
  };
  const reset = (): void => {
    for (const key of Object.keys(counts) as (keyof AdapterCounts)[]) counts[key] = 0;
  };
  return { counts, reset };
}

async function seedLibrary(count: number): Promise<{ disk: ReturnType<typeof memoryAdapter>; vaultFiles: Record<string, string> }> {
  const disk = memoryAdapter();
  const store = new BookStore(disk, PLUGIN_DIR);
  const vaultFiles: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    const id = sha(i + 1);
    const path = `Books/Book ${i}.pdf`;
    vaultFiles[path] = `pdf-content-${i}`;
    const pdf = bookPdf(id, `Book ${i}.pdf`, 120, { vaultPath: path, byteLength: vaultFiles[path].length });
    await store.readers.write(newReaderRecord(pdf));
    await store.place(id, 'c1');
    disk.binary.set(`${PLUGIN_DIR}/covers/${id}.png`, bytes('png'));
  }
  await store.flush();
  return { disk, vaultFiles };
}

describe('startup and I/O budgets with 100 books', () => {
  it('loads 100 steady-state books with minimal I/O, zero full-vault scans, and one library notification', async () => {
    const { disk, vaultFiles } = await seedLibrary(BOOK_COUNT);
    const inst = instrumentAdapter(disk, PLUGIN_DIR);
    const vault = pdfVault(vaultFiles);
    let vaultPdfsCalls = 0;
    const origPdfs = vault.pdfs;
    vault.pdfs = () => {
      vaultPdfsCalls += 1;
      return origPdfs();
    };
    const books = new BookStore(disk, PLUGIN_DIR);
    const covers = new Covers(books.covers);
    let coverNotifications = 0;
    covers.subscribe(() => { coverNotifications += 1; });
    const library = new BookLibrary({ books, covers, sessions: noJobs(), vault: () => vault, coverOf: async (_s, data) => data });
    let libNotifications = 0;
    library.subscribe(() => { libNotifications += 1; });
    await library.load();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(library.getSnapshot().books).toHaveLength(BOOK_COUNT);
    expect(inst.counts.read).toBe(1);
    expect(inst.counts.stat).toBe(0);
    expect(inst.counts.catalogueWrites).toBe(0);
    expect(vaultPdfsCalls).toBe(0);
    expect(libNotifications).toBe(1);
    expect(coverNotifications).toBe(1);

    // Reloading covers when nothing new is on disk should not notify subscribers.
    await covers.load();
    expect(coverNotifications).toBe(1);
  });

  it('rebuilds 100 missing catalogue entries reading and statting only folders holding each book', async () => {
    const { disk } = await seedLibrary(BOOK_COUNT);
    const recDisk = memoryAdapter();
    for (const [k, v] of disk.files) if (!k.endsWith('/books.json')) recDisk.files.set(k, v);
    const recInst = instrumentAdapter(recDisk, PLUGIN_DIR);
    const recStore = new BookStore(recDisk, PLUGIN_DIR);
    await recStore.load();

    expect(recStore.getSnapshot().size).toBe(BOOK_COUNT);
    expect(recInst.counts.read).toBe(BOOK_COUNT);
    expect(recInst.counts.stat).toBe(BOOK_COUNT);
    // Only 1 exists per present reader file + directory checks + books.json/old-collections checks (not 500+).
    expect(recInst.counts.exists).toBeLessThanOrEqual(BOOK_COUNT + 15);
  });

  it('syncs 100 existing or 100 new books with Atlas in O(1) books.list() calls', async () => {
    const atlas = atlasBooks();
    let listCalls = 0;
    const origList = atlas.list;
    atlas.list = () => {
      listCalls += 1;
      return origList();
    };
    const libBooks = Array.from({ length: BOOK_COUNT }, (_, i) => book(sha(i + 1), {
      title: `Book ${i}`,
      collectionId: 'c1',
      cover: true,
      pdf: { kind: 'vault', path: `Books/Book ${i}.pdf` },
      changedAt: 1000 + i,
    }));
    for (const b of libBooks) {
      atlas.held.set(b.sha256, {
        id: b.sha256, name: b.title, collectionId: 'c1', coverPath: null, pdfPath: null, workedAt: 1, provider: PROVIDER_ID,
      });
    }
    const sync1 = syncWithProvider(libraryOf(libBooks), atlasSource(withBooks(atlas)));
    await sync1.running.idle();
    expect(atlas.upserts).toHaveLength(BOOK_COUNT);
    expect(listCalls).toBe(2);
    sync1.stop();

    const atlas2 = atlasBooks();
    let listCalls2 = 0;
    const origList2 = atlas2.list;
    atlas2.list = () => {
      listCalls2 += 1;
      return origList2();
    };
    const newLibBooks = Array.from({ length: BOOK_COUNT }, (_, i) => book(sha(i + 1), {
      title: `Book ${i}`,
      collectionId: null,
      cover: true,
      pdf: { kind: 'vault', path: `Books/Book ${i}.pdf` },
      changedAt: 1000 + i,
    }));
    const sync2 = syncWithProvider(libraryOf(newLibBooks), atlasSource(withBooks(atlas2)));
    await sync2.running.idle();
    expect(atlas2.upserts).toHaveLength(BOOK_COUNT);
    expect(listCalls2).toBe(2);
    sync2.stop();
  });

  it('throttles books.json writes and skips redundant mkdir checks during rapid page turns, then flushes on close', async () => {
    const { disk } = await seedLibrary(50);
    const books = new BookStore(disk, PLUGIN_DIR);
    await books.load();
    const inst = instrumentAdapter(disk, PLUGIN_DIR);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(100_000);

    const firstId = sha(1);
    const record = await books.readers.read(firstId);
    if (!record) throw new Error('missing record');
    const reader = new BookReader(record, { files: books.readers, page: () => new Promise(() => undefined) });
    for (let page = 1; page <= 20; page++) {
      reader.edit({ type: 'view', page });
      await vi.advanceTimersByTimeAsync(700);
    }

    expect(inst.counts.readerWrites).toBe(20);
    expect(inst.counts.catalogueWrites).toBeLessThanOrEqual(3);
    // `reader/` was already ensured during load; only PLUGIN_DIR is checked once on first catalogue write.
    expect(inst.counts.existsDir).toBeLessThanOrEqual(1);
    expect(books.hasPending).toBe(true);

    await reader.close();
    await books.flush();
    expect(books.hasPending).toBe(false);
    expect((await books.readers.read(firstId))?.page).toBe(20);
  });

  it('deduplicates nested watched folders and coalesces bursty settle timers into one timer and batch check', async () => {
    vi.useFakeTimers();
    const nestedPdfs = Array.from({ length: 50 }, (_, i) => (i < 25 ? `Books/New ${i}.pdf` : `Books/Sub/New ${i}.pdf`));
    const wVault = watchVaultStandIn(nestedPdfs);
    const settings = await settingsWith({ watch: { folders: [{ path: 'Books', collectionId: 'c1' }, { path: 'Books/Sub', collectionId: 'c2' }] } });
    let knownPathsCalls = 0;
    const wHeld = new Set<string>();
    const watch = new FolderWatch({
      vault: wVault,
      watch: {
        getSnapshot: () => settings.getSnapshot().watch,
        subscribe: settings.subscribe,
        followMove: (f, t) => settings.followMove(f, t),
        passOver: (s) => settings.passOver(s),
        gone: (p) => settings.gone(p),
      },
      knownPaths: () => {
        knownPathsCalls += 1;
        return wHeld;
      },
      add: async (p) => { wHeld.add(p); return 'added'; },
      onForget: () => () => undefined,
    });
    const stopWatch = watch.start();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(SETTLE_MS + 10);
    expect(wVault.walks).toEqual(['Books']);
    expect(knownPathsCalls).toBe(2);
    expect(wHeld.size).toBe(50);
    stopWatch();
  });

  it('caches knownPdf summaries in memory across repeated reads and invalidates on remove', async () => {
    const disk = memoryAdapter();
    const books = new BookStore(disk, PLUGIN_DIR);
    await books.load();
    const id = sha(1);
    const stamp = { path: 'Books/Book 0.pdf', size: 1000, mtime: 42 };
    await keepKnown(books.pdfs, stamp, { ...scanInfo(10), sha256: id });

    const inst = instrumentAdapter(disk, PLUGIN_DIR);
    const first = await knownInfo(books.pdfs, id, stamp);
    const second = await knownInfo(books.pdfs, id, stamp);
    expect(first?.sha256).toBe(id);
    expect(second?.sha256).toBe(id);
    expect(inst.counts.pdfReads).toBe(0);

    // Cold read on a fresh store reads disk once, then serves the second lookup from cache.
    const freshBooks = new BookStore(disk, PLUGIN_DIR);
    const freshFirst = await knownInfo(freshBooks.pdfs, id, stamp);
    const freshSecond = await knownInfo(freshBooks.pdfs, id, stamp);
    expect(freshFirst?.sha256).toBe(id);
    expect(freshSecond?.sha256).toBe(id);
    expect(inst.counts.pdfReads).toBe(1);

    await freshBooks.pdfs.remove(id);
    expect(await knownInfo(freshBooks.pdfs, id, stamp)).toBeNull();
  });
});
