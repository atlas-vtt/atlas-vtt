import { beforeAll, describe, expect, it, vi } from 'vitest';
import { newReaderRecord } from '../../src/read/readerRecord';
import { BookStore } from '../../src/store/bookStore';
import { bookPdf, memoryAdapter } from '../scanJob/scanFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const DIR = '.obsidian/plugins/atlas-statblock-importer';
const A = 'a'.repeat(64);

describe('a book\'s entry an importer of 2026-12-17 wrote with a name of its own', () => {
  it('is read as the book of its file, and the name is gone once the entry is written again: Atlas keeps a book\'s name', async () => {
    const disk = memoryAdapter();
    const first = new BookStore(disk, DIR);
    await first.readers.write(newReaderRecord(bookPdf(A, 'Deep Dwellers.pdf', 8, { vaultPath: 'Books/Deep Dwellers.pdf' })));
    const kept = JSON.parse(disk.files.get(`${DIR}/books.json`) ?? '{}') as { books: Record<string, unknown>[] };
    disk.files.set(`${DIR}/books.json`, JSON.stringify({ ...kept, books: [{ ...kept.books[0], name: 'Monsters of the deep' }] }));

    const next = new BookStore(disk, DIR);
    await next.load();
    expect(next.entry(A)).toMatchObject({ pdf: { fileName: 'Deep Dwellers.pdf' }, progress: { kind: 'unread' } });
    expect(next.entry(A)).not.toHaveProperty('name');
    await next.place(A, 'c1');
    const written = JSON.parse(disk.files.get(`${DIR}/books.json`) ?? '{}') as { books: Record<string, unknown>[] };
    expect(written.books.map((entry) => [entry.collectionId, 'name' in entry])).toEqual([['c1', false]]);
  });
});
