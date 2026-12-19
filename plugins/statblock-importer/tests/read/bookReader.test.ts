import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookReader } from '../../src/read/BookReader';
import { newReaderRecord } from '../../src/read/readerRecord';
import type { ReaderPage, ReaderRecord } from '../../src/read/readerTypes';
import { bookPdf } from '../scanJob/scanFixtures';

const PDF = bookPdf('f00d'.repeat(16), 'Deep Dwellers.pdf', 40);
const PAGE: ReaderPage = { lines: [], links: [], toPage: [1, 0, 0, -1, 0, 792] };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.useRealTimers();
});

function reader(read: (page: number) => Promise<ReaderPage> = () => Promise.resolve(PAGE)): { reader: BookReader; written: ReaderRecord[]; removed: string[]; asked: number[] } {
  const written: ReaderRecord[] = [];
  const removed: string[] = [];
  const asked: number[] = [];
  const made = new BookReader(newReaderRecord(PDF), {
    files: { write: async (record) => void written.push(record), remove: async (sha256) => void removed.push(sha256) },
    page: (page) => {
      asked.push(page);
      return read(page);
    },
  });
  return { reader: made, written, removed, asked };
}

describe('a book as it is read', () => {
  it('writes its record a moment after the last change, once, and what waits when it closes', async () => {
    const { reader: book, written } = reader();
    book.edit({ type: 'view', page: 3 });
    book.edit({ type: 'toggleBookmark', page: 3 });
    expect(written).toEqual([]);
    await vi.advanceTimersByTimeAsync(700);
    expect(written.map((record) => [record.page, record.bookmarks])).toEqual([[3, [3]]]);
    book.edit({ type: 'toggleBookmark', page: 5 });
    await book.close();
    expect(written.at(-1)?.bookmarks).toEqual([3, 5]);
    book.edit({ type: 'view', page: 9 });
    expect(book.store.getState().page).toBe(3);
  });

  it('reads a page from the worker once, asks again for one that failed, and removes its record when forgotten', async () => {
    let fail = true;
    const { reader: book, asked, removed } = reader((page) => (page === 5 && fail ? Promise.reject(new Error('busy')) : Promise.resolve(PAGE)));
    await book.page(2);
    await book.page(2);
    await expect(book.page(5)).rejects.toThrow('busy');
    fail = false;
    await expect(book.page(5)).resolves.toBe(PAGE);
    expect(asked).toEqual([2, 5, 5]);
    await book.forget(PDF.sha256);
    expect(removed).toEqual([PDF.sha256]);
  });
});
