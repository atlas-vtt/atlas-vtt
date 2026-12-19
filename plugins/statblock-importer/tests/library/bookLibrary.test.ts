import { BookLives } from '../../src/book/BookLives';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import { sha256Hex } from '../../src/library/pdfLocator';
import { newReaderRecord } from '../../src/read/readerRecord';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { BookStore } from '../../src/store/bookStore';
import type { BookSession } from '../../src/book/BookSession';
import type { BookSessions } from '../../src/book/BookSessions';
import type { ExtractionState } from '../../src/extract/extractionState';
import { bookPdf, fiveE, memoryAdapter } from '../scanJob/scanFixtures';
import { storeOn } from '../scanJob/scanJobFixtures';
import { sessionStandIn } from '../support/sessionStandIn';
import { bytes, DIR, noJobs, ORPHAN, pdfVault } from './librarySupport';

interface SetUp {
  readonly library: BookLibrary;
  readonly books: BookStore;
  readonly disk: ReturnType<typeof memoryAdapter>;
  readonly vault: ReturnType<typeof pdfVault>;
  readonly sha256: string;
  readonly drawn: string[];
}

async function setUp(): Promise<SetUp> {
  vi.stubGlobal('window', globalThis);
  const sha256 = await sha256Hex(bytes('the book pdf'));
  const disk = memoryAdapter();
  const books = storeOn(disk);
  await books.drafts.write(draftOf(bookPdf(sha256, 'Deep Dwellers.pdf', 8, { vaultPath: 'Books/Deep Dwellers.pdf', byteLength: 12 }), [fiveE(1, 'Aboleth')], { templateId: null, createMode: 'new', folder: 'Bestiary' }));
  disk.binary.set(`${DIR}/covers/${ORPHAN}.png`, bytes('old cover'));
  const vault = pdfVault({ 'Moved/Renamed.pdf': 'the book pdf', 'Other.pdf': 'another pdf!' });
  const drawn: string[] = [];
  const library = new BookLibrary({
    books,
    covers: new Covers(books.covers),
    sessions: noJobs(),
    vault: () => vault,
    coverOf: async (sha, data) => {
      drawn.push(sha);
      return data;
    },
  });
  return { library, books, disk, vault, sha256, drawn };
}

/** A promise held until the test lets it go. */
function held(): { readonly wait: Promise<void>; readonly open: () => void } {
  let open = (): void => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

describe('the library\'s store', () => {
  it('lists the drafts once looked at, finds a moved PDF by its hash, remembers where, and draws its cover once', async () => {
    const { library, books, disk, sha256, drawn } = await setUp();
    expect(library.getSnapshot().loaded).toBe(false);
    library.subscribe(() => undefined);
    await vi.waitFor(() => expect(library.getSnapshot().books[0]?.pdf).toEqual({ kind: 'vault', path: 'Moved/Renamed.pdf' }));
    await vi.waitFor(async () => expect([books.entry(sha256)?.pdf.vaultPath, (await books.drafts.read(sha256))?.pdf.vaultPath]).toEqual(['Moved/Renamed.pdf', 'Moved/Renamed.pdf']));
    await vi.waitFor(() => expect(library.getSnapshot().books[0]?.cover).toBe(true));
    expect([drawn, [...disk.binary.keys()]]).toEqual([[sha256], [`${DIR}/covers/${sha256}.png`]]);
    expect(library.getSnapshot().books.map((book) => [book.title, book.stage])).toEqual([['Renamed', { kind: 'draft', statblocks: 1, withArt: 0, save: 'unsaved' }]]);
  });

  it('follows a PDF moved in the vault, and says where a book\'s PDF is', async () => {
    const { library, books, vault, sha256 } = await setUp();
    library.subscribe(() => undefined);
    await vi.waitFor(() => expect(library.getSnapshot().books[0]?.pdf.kind).toBe('vault'));
    vault.move('Moved/Renamed.pdf', 'Shelf/Deep Dwellers.pdf');
    await vi.waitFor(async () => expect((await books.drafts.read(sha256))?.pdf.vaultPath).toBe('Shelf/Deep Dwellers.pdf'));
    expect(library.getSnapshot().books.map((book) => book.title)).toEqual(['Deep Dwellers']);
    expect(await library.whereIs(sha256)).toEqual({ kind: 'vault', path: 'Shelf/Deep Dwellers.pdf' });
    expect(await library.whereIs('f'.repeat(64))).toBeNull();
  });

  it('keeps nothing of a book once it is forgotten, though its PDF was found while the forget waited, and writes nothing of it when found again', async () => {
    const { library, books, disk, vault, sha256 } = await setUp();
    const reading = held();
    const removing = held();
    const read = vault.read;
    const looked = vi.fn();
    vault.read = async (path): Promise<ArrayBuffer | null> => {
      looked();
      await reading.wait;
      return read(path);
    };
    const remove = disk.remove;
    disk.remove = async (path): Promise<void> => {
      if (path.includes('/drafts/')) await removing.wait;
      await remove(path);
    };
    library.subscribe(() => undefined);
    await vi.waitFor(() => expect(looked).toHaveBeenCalled());
    const forgotten = library.forget(sha256);
    expect(library.getSnapshot().books).toEqual([]);
    reading.open();
    await new Promise((resolve) => setTimeout(resolve, 20));
    removing.open();
    await forgotten;
    await library.found(sha256, 'Moved/Renamed.pdf');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect([await books.drafts.read(sha256), [...disk.binary.keys()].filter((path) => path.includes(sha256)), books.entry(sha256), library.getSnapshot().books]).toEqual([null, [], null, []]);
  });

  it('forgets a book with every file of it, in one call', async () => {
    const { library, books, disk, sha256 } = await setUp();
    const pdf = (await books.drafts.read(sha256))?.pdf;
    if (!pdf) throw new Error('No draft.');
    await books.readers.write(newReaderRecord(pdf));
    await books.readings.write({ version: 1, pdf, reader: { reader: 'scan', version: 1 }, template: 'builtin:5e-2024-monster', statblocks: [fiveE(1, 'Aboleth')], skippedPages: [], progress: { kind: 'complete' } });
    library.subscribe(() => undefined);
    await vi.waitFor(() => expect(library.getSnapshot().books[0]?.cover).toBe(true));
    await library.forget(sha256);
    expect([library.getSnapshot().books, [...disk.binary.keys()], [...disk.files.keys()], books.entry(sha256)]).toEqual([[], [], [`${DIR}/books.json`], null]);
  });

  it('shows no library as read while its entries cannot be read, and reads them when it is looked at again', async () => {
    const { disk, vault, sha256 } = await setUp();
    const list = disk.list;
    disk.list = () => Promise.reject(new Error('The folder could not be listed.'));
    const books = storeOn(disk);
    const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions: noJobs(), vault: () => vault, coverOf: async (_sha, data) => data });
    library.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(library.getSnapshot()).toEqual({ loaded: false, books: [] });
    disk.list = list;
    library.subscribe(() => undefined);
    await vi.waitFor(() => expect(library.getSnapshot()).toMatchObject({ loaded: true, books: [{ sha256 }] }));
  });

  it('lists a book read and not opened, finds its PDF by its hash, and forgets it with its reading', async () => {
    vi.stubGlobal('window', globalThis);
    const sha256 = await sha256Hex(bytes('the book pdf'));
    const books = storeOn();
    const { readings } = books;
    const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions: noJobs(), vault: () => pdfVault({ 'Moved/Renamed.pdf': 'the book pdf' }), coverOf: async (_sha, data) => data });
    await readings.write({ version: 1, pdf: bookPdf(sha256, 'Deep Dwellers.pdf', 8, { vaultPath: 'Books/Deep Dwellers.pdf', byteLength: 12 }), reader: { reader: 'scan', version: 1 }, template: 'builtin:5e-2024-monster', statblocks: [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')], skippedPages: [], progress: { kind: 'complete' } });
    library.subscribe(() => undefined);
    await vi.waitFor(() => expect(library.getSnapshot().books.map((book) => [book.title, book.stage, book.pdf])).toEqual([['Renamed', { kind: 'read', found: 2 }, { kind: 'vault', path: 'Moved/Renamed.pdf' }]]));
    expect(await library.whereIs(sha256)).toEqual({ kind: 'vault', path: 'Moved/Renamed.pdf' });
    await library.forget(sha256);
    expect([await readings.read(sha256), library.getSnapshot().books]).toEqual([null, []]);
  });
});

describe('a cover removed while it is drawn', () => {
  it('stays removed, and the book has none', async () => {
    const adapter = memoryAdapter();
    const write = adapter.writeBinary;
    const started = vi.fn();
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    adapter.writeBinary = async (path, data): Promise<void> => {
      started();
      await held;
      await write(path, data);
    };
    const covers = new Covers(storeOn(adapter).covers);
    covers.make(ORPHAN, () => Promise.resolve(bytes('cover')));
    await vi.waitFor(() => expect(started).toHaveBeenCalled());
    const removed = covers.remove(ORPHAN);
    release();
    await removed;
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect([[...adapter.binary.keys()], covers.getSnapshot().has(ORPHAN)]).toEqual([[], false]);
  });
});

describe('a cover\'s address', () => {
  it('stays the same until the cover is drawn again, though the adapter stamps every call anew', async () => {
    const covers = new Covers(storeOn().covers);
    const first = covers.src('a'.repeat(64));
    expect(covers.src('a'.repeat(64))).toBe(first);
    covers.make('a'.repeat(64), () => Promise.resolve(bytes('cover')));
    await vi.waitFor(() => expect(covers.getSnapshot().has('a'.repeat(64))).toBe(true));
    expect(covers.src('a'.repeat(64))).not.toBe(first);
  });
});

/** A session's jobs that come one after the other, each a book read in a store of its own, opened as `probe` opens a book. */
function session(books: BookStore): { readonly sessions: BookSessions; readonly add: (sha256: string, fileName: string) => Promise<StoreApi<ExtractionState>> } {
  const jobs: BookSession[] = [];
  const listeners = new Set<() => void>();
  const sessions = {
    lives: new BookLives(),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    all: () => jobs,
    forBook: (sha256: string) => jobs.find((job) => job.sha256 === sha256) ?? null,
  } as unknown as BookSessions;
  const add = async (sha256: string, fileName: string): Promise<StoreApi<ExtractionState>> => {
    const source = { kind: 'vault', path: `Books/${fileName}` } as const;
    await books.readers.write(newReaderRecord(bookPdf(sha256, fileName, 8, { vaultPath: source.path })));
    const { session, state } = sessionStandIn({ fileName, sha256, sessionId: `scan-${sha256}`, source, createdAt: Date.now(), document: { pageSize: () => ({ width: 600, height: 800 }), pagePicture: () => new Promise(() => undefined) } });
    jobs.push(session);
    for (const listener of listeners) listener();
    return state;
  };
  return { sessions, add };
}

describe('the order of the library', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists the book worked on last first: one being read comes before one opened after it began', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_000);
    const books = storeOn();
    const { sessions, add } = session(books);
    const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions, vault: () => pdfVault({}), coverOf: async (_sha, data) => data });
    const titles = (): string[] => library.getSnapshot().books.map((book) => book.title);
    const reading = await add('a'.repeat(64), 'Deep Dwellers.pdf');
    reading.setState({ phase: { kind: 'reading', page: 1, total: 8 } });
    vi.setSystemTime(2_000);
    await add('b'.repeat(64), 'Sky Lords.pdf');
    expect(titles()).toEqual(['Sky Lords', 'Deep Dwellers']);
    vi.setSystemTime(3_000);
    reading.setState({ phase: { kind: 'reading', page: 2, total: 8 } });
    await vi.waitFor(() => expect(titles()).toEqual(['Deep Dwellers', 'Sky Lords']));
  });

  it('lists a book opened again first, though its job was already held', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_000);
    const books = storeOn();
    const { sessions, add } = session(books);
    const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions, vault: () => pdfVault({}), coverOf: async (_sha, data) => data });
    await add('a'.repeat(64), 'Deep Dwellers.pdf');
    vi.setSystemTime(2_000);
    await add('b'.repeat(64), 'Sky Lords.pdf');
    vi.setSystemTime(3_000);
    library.worked('a'.repeat(64));
    await vi.waitFor(() => expect(library.getSnapshot().books.map((book) => [book.title, book.changedAt])).toEqual([['Deep Dwellers', 3_000], ['Sky Lords', 2_000]]));
  });
});

describe('the library listed on the next start', () => {
  it('gives every book its title, place and collection from the entries alone, opening no draft, reading or reader record', async () => {
    vi.stubGlobal('window', globalThis);
    const disk = memoryAdapter();
    const before = storeOn(disk);
    const drafted = bookPdf('a'.repeat(64), 'Deep Dwellers.pdf', 8, { vaultPath: 'Books/Deep Dwellers.pdf' });
    await before.drafts.write(draftOf(drafted, [fiveE(1, 'Aboleth')], { templateId: null, createMode: 'new', folder: 'Bestiary' }));
    await before.place(drafted.sha256, 'Underdark');
    await before.readers.write(newReaderRecord(bookPdf('b'.repeat(64), 'Sky Lords.pdf', 8, { vaultPath: 'Shelf/Sky Lords.pdf' })));
    const opened: string[] = [];
    const read = disk.read;
    disk.read = async (path): Promise<string> => {
      opened.push(path);
      return read(path);
    };
    const books = storeOn(disk);
    const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions: noJobs(), vault: () => pdfVault({ 'Books/Deep Dwellers.pdf': 'x', 'Shelf/Sky Lords.pdf': 'y' }), coverOf: async () => new Promise(() => undefined) });
    await library.load();
    expect(library.getSnapshot().books.map((book) => [book.title, book.pdf, book.collectionId]).sort()).toEqual([
      ['Deep Dwellers', { kind: 'vault', path: 'Books/Deep Dwellers.pdf' }, 'Underdark'],
      ['Sky Lords', { kind: 'vault', path: 'Shelf/Sky Lords.pdf' }, null],
    ]);
    expect(opened).toEqual([`${DIR}/books.json`]);
  });
});
