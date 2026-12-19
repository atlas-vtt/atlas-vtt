import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newReaderRecord } from '../../src/read/readerRecord';
import type { ReaderRecord } from '../../src/read/readerTypes';
import { Autosave } from '../../src/store/autosave';
import { BookStore } from '../../src/store/bookStore';
import { bookPdf, memoryAdapter } from '../scanJob/scanFixtures';

const DIR = '.obsidian/plugins/atlas-statblock-importer';
const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

beforeEach(() => {
  vi.stubGlobal('window', globalThis);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The plugin's folder in memory, whose files another program holds open: removing one throws while `held` says so, as Windows does. */
function heldDisk(held: (path: string) => boolean): ReturnType<typeof memoryAdapter> {
  const disk = memoryAdapter();
  const remove = disk.remove.bind(disk);
  disk.remove = async (path) => {
    if (held(path)) throw new Error('EBUSY: resource busy or locked');
    return remove(path);
  };
  return disk;
}

const marked = (sha256: string, page: number): ReaderRecord => ({ ...newReaderRecord(bookPdf(sha256, 'Deep Dwellers.pdf', 8)), bookmarks: [page] });
const kept = (disk: ReturnType<typeof memoryAdapter>, sha256: string): unknown => JSON.parse(disk.files.get(`${DIR}/reader/${sha256}.json`) ?? 'null');

/** Runs `work` while the timers its waits set go off. */
async function settled<T>(work: Promise<T>): Promise<T> {
  const done = work.then((value) => ({ value }), (error: unknown) => ({ error }));
  await vi.runAllTimersAsync();
  const result = await done;
  if ('error' in result) throw result.error;
  return result.value;
}

describe('a book\'s file held open by another program', () => {
  it('is written once the program lets go of it, a moment later', async () => {
    let busy = 2;
    const disk = heldDisk((path) => path.includes('/reader/') && busy-- > 0);
    const store = new BookStore(disk, DIR);
    await store.readers.write(marked(A, 1));
    await settled(store.readers.write(marked(A, 3)));
    expect(kept(disk, A)).toMatchObject({ bookmarks: [3] });
  });

  it('that stays held tells the user once for the book, and what waits is written by the next save once it is let go', async () => {
    let holding = false;
    const disk = heldDisk(() => holding);
    const unwritten: string[] = [];
    const store = new BookStore(disk, DIR, { unwritten: (sha256) => unwritten.push(sha256) });
    await store.readers.write(marked(A, 1));
    await store.readers.write(marked(B, 1));
    holding = true;
    const reader = new Autosave(store.readers, 'reader record');
    reader.schedule(marked(A, 2));
    await settled(reader.flush());
    reader.schedule(marked(A, 3));
    await settled(reader.flush());
    await settled(store.readers.write(marked(B, 2)).catch(() => undefined));
    expect([unwritten, kept(disk, A)]).toEqual([[A, B], expect.objectContaining({ bookmarks: [1] })]);
    holding = false;
    await reader.flush();
    expect(kept(disk, A)).toMatchObject({ bookmarks: [3] });
  });
});
