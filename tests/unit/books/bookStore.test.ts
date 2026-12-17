// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { BookStore } from '../../../src/app/books/BookStore';
import { BOOKS_FILE, BOOKS_TEMPORARY_FILE, serializeBooks } from '../../../src/app/books/booksFile';
import type { BookAsset } from '../../../src/app/books/bookTypes';
import { createInMemoryApp, interceptWrites } from '../../mocks/inMemoryVault';

const book = (fields: Partial<BookAsset> = {}): BookAsset => ({
  id: 'a1', type: 'book', name: 'Field Guide', customName: null, collection: 'Default', collectionUid: 'u-default', tags: ['Bestiary'],
  createdAt: 1, modifiedAt: 2, coverPath: '.obsidian/plugins/reader/covers/a1.png', pdfPath: 'Books/Field Guide.pdf', provider: 'reader', ...fields,
});

describe('the books file', () => {
  it('keeps the books in the device\'s hidden data folder, written through a temporary file, and reads them back', async () => {
    const { app, files } = createInMemoryApp();
    const store = new BookStore(app.vault.adapter);
    await store.edit((books) => { books.set('a1', book()); });
    expect(BOOKS_FILE).toBe('atlas-vtt/.atlas-data/books.json');
    expect(files.has(BOOKS_TEMPORARY_FILE)).toBe(false);
    expect(JSON.parse(files.get(BOOKS_FILE)!)).toEqual({ format: 1, books: [book()] });

    const again = new BookStore(app.vault.adapter);
    await again.load();
    expect(again.getSnapshot()).toEqual([book()]);
  });

  it('keeps the user\'s name for a book, and reads a file without one as a book the user never renamed', async () => {
    const { app } = createInMemoryApp({ files: { [BOOKS_FILE]: serializeBooks([book({ customName: 'Monster Manual' }), book({ id: 'b2' })]) } });
    const written = JSON.parse(serializeBooks([book({ id: 'b2' })])) as { books: Record<string, unknown>[] };
    delete written.books[0]!.customName;
    const store = new BookStore(app.vault.adapter);
    await store.load();
    expect(store.getSnapshot().map((each) => each.customName)).toEqual(['Monster Manual', null]);

    const older = createInMemoryApp({ files: { [BOOKS_FILE]: JSON.stringify(written) } });
    const fromOlder = new BookStore(older.app.vault.adapter);
    await fromOlder.load();
    expect(fromOlder.get('b2')?.customName).toBeNull();
  });

  it('writes nothing for an edit that changed no book', async () => {
    const { app, files } = createInMemoryApp();
    const store = new BookStore(app.vault.adapter);
    await store.edit(() => undefined);
    expect(files.has(BOOKS_FILE)).toBe(false);
  });

  it('reads the temporary file a write stopped beside a removed file', async () => {
    const { app } = createInMemoryApp({ files: { [BOOKS_TEMPORARY_FILE]: serializeBooks([book()]) } });
    const store = new BookStore(app.vault.adapter);
    await store.load();
    expect(store.getSnapshot().map((each) => each.id)).toEqual(['a1']);
  });

  it('never writes over a file a newer Atlas wrote', async () => {
    const newer = JSON.stringify({ format: 2, books: [book(), { id: 'x', future: true }] });
    const { app, files } = createInMemoryApp({ files: { [BOOKS_FILE]: newer } });
    const store = new BookStore(app.vault.adapter);
    await store.edit((books) => { books.delete('a1'); });
    expect(store.getSnapshot()).toEqual([]);
    expect(files.get(BOOKS_FILE)).toBe(newer);
  });

  it('keeps a copy of a file it cannot read and starts empty', async () => {
    const { app, files } = createInMemoryApp({ files: { [BOOKS_FILE]: '{ not json' } });
    const store = new BookStore(app.vault.adapter);
    await store.load();
    expect(store.getSnapshot()).toEqual([]);
    expect([...files.keys()].some((path) => /^atlas-vtt\/\.atlas-data\/books\.unreadable-.+\.json$/.test(path))).toBe(true);
  });

  it('keeps a copy of an unreadable temporary file a write left alone, and writes the books beside it', async () => {
    const { app, files } = createInMemoryApp({ files: { [BOOKS_TEMPORARY_FILE]: '{ not json' } });
    const store = new BookStore(app.vault.adapter);
    await store.edit((books) => { books.set('a1', book()); });
    const copies = [...files.keys()].filter((path) => /^atlas-vtt\/\.atlas-data\/books\.unreadable-.+\.json$/.test(path));
    expect(copies.map((path) => files.get(path))).toEqual(['{ not json']);
    expect(JSON.parse(files.get(BOOKS_FILE)!).books).toEqual([book()]);
  });

  it('never writes over a file of a newer format, whatever it holds', async () => {
    const newer = JSON.stringify({ format: 2, shelves: [{ id: 'a1' }] });
    const { app, files } = createInMemoryApp({ files: { [BOOKS_FILE]: newer } });
    const store = new BookStore(app.vault.adapter);
    await store.edit((books) => { books.set('a1', book()); });
    expect(files.get(BOOKS_FILE)).toBe(newer);
    expect([...files.keys()].filter((path) => path.includes('unreadable'))).toEqual([]);
  });

  it('keeps the books as they were when an edit could not be written, and says so', async () => {
    const { app } = createInMemoryApp({ files: { [BOOKS_FILE]: serializeBooks([book()]) } });
    const store = new BookStore(app.vault.adapter);
    await store.load();
    const heard = vi.fn();
    store.subscribe(heard);
    interceptWrites(app.vault.adapter, 'write', () => { throw new Error('disk full'); });

    await expect(store.edit((books) => { books.delete('a1'); })).rejects.toThrow('disk full');
    expect(store.getSnapshot()).toEqual([book()]);
    expect(heard).not.toHaveBeenCalled();
  });

  it('reads the file again after a reading that failed', async () => {
    const { app } = createInMemoryApp({ files: { [BOOKS_FILE]: serializeBooks([book()]) } });
    vi.mocked(app.vault.adapter.exists).mockRejectedValueOnce(new Error('busy'));
    const store = new BookStore(app.vault.adapter);
    await expect(store.load()).rejects.toThrow('busy');
    await store.load();
    expect(store.getSnapshot()).toEqual([book()]);
  });

  it('applies edits made at once one after the other, none lost', async () => {
    const { app, files } = createInMemoryApp();
    const store = new BookStore(app.vault.adapter);
    await Promise.all([
      store.edit((books) => { books.set('a1', book()); }),
      store.edit((books) => { books.set('b2', book({ id: 'b2' })); }),
    ]);
    expect(store.getSnapshot().map((each) => each.id)).toEqual(['a1', 'b2']);
    expect(JSON.parse(files.get(BOOKS_FILE)!).books.map((each: BookAsset) => each.id)).toEqual(['a1', 'b2']);
  });
});

