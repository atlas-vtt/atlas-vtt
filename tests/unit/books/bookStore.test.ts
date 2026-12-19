// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { BookStore } from '../../../src/app/books/BookStore';
import { BOOKS_FILE, BOOKS_TEMPORARY_FILE, serializeBooks } from '../../../src/app/books/booksFile';
import type { BookAsset } from '../../../src/app/books/bookTypes';
import { createInMemoryApp, interceptWrites } from '../../mocks/inMemoryVault';
import { cloneDisk, diskOf, FakeBookFiles } from '../../helpers/bookFilesFake';

const book = (fields: Partial<BookAsset> = {}): BookAsset => ({
  id: 'a1', type: 'book', name: 'Field Guide', customName: null, collection: 'Default', collectionUid: 'u-default', tags: ['Bestiary'],
  createdAt: 1, modifiedAt: 2, coverPath: '.obsidian/plugins/reader/covers/a1.png', pdfPath: 'Books/Field Guide.pdf', aspect: null, provider: 'reader', ...fields,
});

describe('the books file', () => {
  it('keeps the books in the device\'s hidden data folder, written through a temporary file, and reads them back', async () => {
    const { app, files } = createInMemoryApp();
    const store = new BookStore(app.vault.adapter, () => true);
    await store.edit((books) => { books.set('a1', book()); });
    expect(BOOKS_FILE).toBe('atlas-vtt/.atlas-data/books.json');
    expect(files.has(BOOKS_TEMPORARY_FILE)).toBe(false);
    expect(JSON.parse(files.get(BOOKS_FILE)!)).toEqual({ format: 1, books: [book()] });

    const again = new BookStore(app.vault.adapter, () => true);
    await again.load();
    expect(again.getSnapshot()).toEqual([book()]);
  });

  it('keeps the user\'s name for a book, and reads a file without one as a book the user never renamed', async () => {
    const { app } = createInMemoryApp({ files: { [BOOKS_FILE]: serializeBooks([book({ customName: 'Monster Manual' }), book({ id: 'b2' })]) } });
    const written = JSON.parse(serializeBooks([book({ id: 'b2' })])) as { books: Record<string, unknown>[] };
    delete written.books[0]!.customName;
    const store = new BookStore(app.vault.adapter, () => true);
    await store.load();
    expect(store.getSnapshot().map((each) => each.customName)).toEqual(['Monster Manual', null]);

    const older = createInMemoryApp({ files: { [BOOKS_FILE]: JSON.stringify(written) } });
    const fromOlder = new BookStore(older.app.vault.adapter, () => true);
    await fromOlder.load();
    expect(fromOlder.get('b2')?.customName).toBeNull();
  });

  it('writes nothing for an edit that changed no book', async () => {
    const { app, files } = createInMemoryApp();
    const store = new BookStore(app.vault.adapter, () => true);
    await store.edit(() => undefined);
    expect(files.has(BOOKS_FILE)).toBe(false);
  });

  it('reads the temporary file a write stopped beside a removed file', async () => {
    const { app } = createInMemoryApp({ files: { [BOOKS_TEMPORARY_FILE]: serializeBooks([book()]) } });
    const store = new BookStore(app.vault.adapter, () => true);
    await store.load();
    expect(store.getSnapshot().map((each) => each.id)).toEqual(['a1']);
  });

  it('never writes over a file of a newer format, whatever it holds', async () => {
    const newer = JSON.stringify({ format: 2, shelves: [{ id: 'a1' }] });
    const { app, files } = createInMemoryApp({ files: { [BOOKS_FILE]: newer } });
    const store = new BookStore(app.vault.adapter, () => true);
    await store.edit((books) => { books.set('a1', book()); });
    expect(files.get(BOOKS_FILE)).toBe(newer);
    expect([...files.keys()].filter((path) => path.includes('unreadable'))).toEqual([]);
  });

  it('keeps the books as they were when an edit could not be written, and says so', async () => {
    const { app } = createInMemoryApp({ files: { [BOOKS_FILE]: serializeBooks([book()]) } });
    const store = new BookStore(app.vault.adapter, () => true);
    await store.load();
    const heard = vi.fn();
    store.subscribe(heard);
    interceptWrites(app.vault.adapter, 'write', () => { throw new Error('disk full'); });

    await expect(store.edit((books) => { books.delete('a1'); })).rejects.toThrow('disk full');
    expect(store.getSnapshot()).toEqual([book()]);
    expect(heard).not.toHaveBeenCalled();
  });

  it.each([BOOKS_FILE, BOOKS_TEMPORARY_FILE])('keeps an edit that is on disk where the rename fails and so does the look at %s after it', async (looked) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const files = new FakeBookFiles(diskOf({ [BOOKS_FILE]: serializeBooks([book()]) }));
    const store = new BookStore(files, () => true);
    await store.load();
    let renameFailed = false;
    files.answer = (call) => {
      if (call.method === 'rename' && !renameFailed) {
        renameFailed = true;
        return 'throws';
      }
      return renameFailed && call.method === 'exists' && call.path === looked ? 'throws' : 'acts';
    };

    await store.edit((books) => { books.set('b2', book({ id: 'b2' })); });

    expect(renameFailed).toBe(true);
    expect(store.getSnapshot().map((each) => each.id)).toEqual(['a1', 'b2']);
    const fresh = new BookStore(new FakeBookFiles(cloneDisk(files.disk)), () => true);
    await fresh.load();
    expect(fresh.getSnapshot()).toEqual(store.getSnapshot());
  });

  it('applies edits made at once one after the other, none lost', async () => {
    const { app, files } = createInMemoryApp();
    const store = new BookStore(app.vault.adapter, () => true);
    await Promise.all([
      store.edit((books) => { books.set('a1', book()); }),
      store.edit((books) => { books.set('b2', book({ id: 'b2' })); }),
    ]);
    expect(store.getSnapshot().map((each) => each.id)).toEqual(['a1', 'b2']);
    expect(JSON.parse(files.get(BOOKS_FILE)!).books.map((each: BookAsset) => each.id)).toEqual(['a1', 'b2']);
  });
});

