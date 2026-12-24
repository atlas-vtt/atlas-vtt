// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { BookStore } from '../../../src/app/books/BookStore';
import { BOOKS_FILE, BOOKS_TEMPORARY_FILE, serializeBooks } from '../../../src/app/books/booksFile';
import type { BookAsset } from '../../../src/app/books/bookTypes';
import { createInMemoryApp, interceptWrites } from '../../mocks/inMemoryVault';

const book = (fields: Partial<BookAsset> = {}): BookAsset => ({
  id: 'a1', type: 'book', name: 'Field Guide', customName: 'My Guide', collection: 'Default', collectionUid: 'u-default', tags: ['Bestiary'],
  createdAt: 1, modifiedAt: 2, coverPath: null, pdfPath: 'Books/Field Guide.pdf', aspect: null, provider: 'reader', ...fields,
});
const added = book({ id: 'b2', customName: null, tags: [] });
const STORED = serializeBooks([book()]);
const COPY = /^atlas-vtt\/\.atlas-data\/books\.unreadable-.+\.json$/;

const copiesIn = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => COPY.test(path)).map((path) => files.get(path)!);
const storedIds = (files: Map<string, string>): string[] => (JSON.parse(files.get(BOOKS_FILE)!) as { books: BookAsset[] }).books.map((each) => each.id);

describe('a books file another write renames while it is read', () => {
  it('reads the file another write renamed into place between its looks for the file and for the temporary one', async () => {
    const { app } = createInMemoryApp({ files: { [BOOKS_TEMPORARY_FILE]: STORED } });
    let landed = false;
    interceptWrites(app.vault.adapter, 'exists', (path) => {
      if (path !== BOOKS_TEMPORARY_FILE || landed) return;
      landed = true;
      void app.vault.adapter.rename(BOOKS_TEMPORARY_FILE, BOOKS_FILE);
    });
    const store = new BookStore(app.vault.adapter, () => true);
    await store.load();
    expect(landed).toBe(true);
    expect(store.getSnapshot()).toEqual([book()]);
  });
});

/**
 * A file Atlas reached that holds no books file is kept aside once, and the store goes on with what it could read: its
 * next edit writes the file anew.
 */
describe('a books file Atlas reached with wrong content', () => {
  const contents: { what: string; text: string; read: readonly string[] }[] = [
    { what: 'no JSON', text: '{ not json', read: [] },
    { what: 'cut off', text: STORED.slice(0, 60), read: [] },
    { what: 'empty', text: '', read: [] },
    { what: 'a list, not a books file', text: '[]', read: [] },
    { what: 'null', text: 'null', read: [] },
    { what: 'a books file without its list', text: '{ "format": 1 }', read: [] },
    { what: 'books that are no list', text: '{ "format": 1, "books": {} }', read: [] },
    { what: 'an entry that is no book beside a book', text: JSON.stringify({ format: 1, books: [book(), { id: 'x1' }] }), read: ['a1'] },
  ];
  const cases = contents.flatMap((content) => [BOOKS_FILE, BOOKS_TEMPORARY_FILE].map((path) => ({ ...content, path })));

  it.each(cases)('keeps a copy of $what in $path once and goes on with the books it read', async ({ text, path, read }) => {
    const { app, files } = createInMemoryApp({ files: { [path]: text } });
    const store = new BookStore(app.vault.adapter, () => true);
    await store.load();
    await store.load();
    expect(store.isLoaded()).toBe(true);
    expect(store.getSnapshot().map((each) => each.id)).toEqual(read);
    expect(copiesIn(files)).toEqual([text]);

    await store.edit((books) => { books.set('b2', added); });
    expect(storedIds(files)).toEqual([...read, 'b2']);
    expect(files.has(BOOKS_TEMPORARY_FILE)).toBe(false);
    expect(copiesIn(files)).toEqual([text]);
  });

  it('reads a newer format without copying it aside and never writes over it', async () => {
    const newer = JSON.stringify({ format: 2, books: [book(), { id: 'x1', future: true }] });
    const { app, files } = createInMemoryApp({ files: { [BOOKS_FILE]: newer } });
    const store = new BookStore(app.vault.adapter, () => true);
    await store.edit((books) => { books.set('b2', added); });
    expect(store.getSnapshot().map((each) => each.id)).toEqual(['a1', 'b2']);
    expect(files.get(BOOKS_FILE)).toBe(newer);
    expect(copiesIn(files)).toEqual([]);
  });
});
