// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { DataAdapter } from 'obsidian';
import { BookStore } from '../../../src/app/books/BookStore';
import { BOOKS_FILE, BOOKS_TEMPORARY_FILE, serializeBooks } from '../../../src/app/books/booksFile';
import type { BookAsset } from '../../../src/app/books/bookTypes';
import { createInMemoryApp, interceptWrites } from '../../mocks/inMemoryVault';

const book = (fields: Partial<BookAsset> = {}): BookAsset => ({
  id: 'a1', type: 'book', name: 'Field Guide', customName: 'My Guide', collection: 'Default', collectionUid: 'u-default', tags: ['Bestiary'],
  createdAt: 1, modifiedAt: 2, coverPath: null, pdfPath: 'Books/Field Guide.pdf', provider: 'reader', ...fields,
});
const added = book({ id: 'b2', customName: null, tags: [] });
const STORED = serializeBooks([book()]);
const COPY = /^atlas-vtt\/\.atlas-data\/books\.unreadable-.+\.json$/;

type Call = 'exists' | 'read' | 'copy' | 'mkdir' | 'write' | 'remove' | 'rename';

/** `call` on `path` rejects `times` times, as while a sync tool or a virus scanner holds the file; then it works again. */
function busy(adapter: DataAdapter, call: Call, path: string, times: number): void {
  let left = times;
  interceptWrites(adapter, call, (first) => {
    if (first !== path || left === 0) return;
    left--;
    throw new Error(`EBUSY: ${call} ${path}`);
  });
}

const copiesIn = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => COPY.test(path)).map((path) => files.get(path)!);
const storedIds = (files: Map<string, string>): string[] => (JSON.parse(files.get(BOOKS_FILE)!) as { books: BookAsset[] }).books.map((each) => each.id);

/** What Atlas started anew reads from the files as they are now, the file no longer held. */
async function readAfresh(files: Map<string, string>): Promise<readonly BookAsset[]> {
  const fresh = new BookStore(createInMemoryApp({ files: Object.fromEntries(files) }).app.vault.adapter);
  await fresh.load();
  return fresh.getSnapshot();
}

const ONCE_AND_REPEATEDLY = [1, 3];

/**
 * A file Atlas could not reach is never taken for a file with wrong content: it is never copied aside and never
 * written over, the store stays unread, and the next call reads it again.
 */
describe('a books file Atlas could not reach while reading it', () => {
  const cases: { what: string; files: Record<string, string>; call: Call; path: string; read: readonly string[] }[] = [
    { what: 'whether the file is there', files: { [BOOKS_FILE]: STORED }, call: 'exists', path: BOOKS_FILE, read: ['a1'] },
    { what: 'whether the temporary file is there', files: { [BOOKS_TEMPORARY_FILE]: STORED }, call: 'exists', path: BOOKS_TEMPORARY_FILE, read: ['a1'] },
    { what: 'the file\'s text', files: { [BOOKS_FILE]: STORED }, call: 'read', path: BOOKS_FILE, read: ['a1'] },
    { what: 'the temporary file\'s text', files: { [BOOKS_TEMPORARY_FILE]: STORED }, call: 'read', path: BOOKS_TEMPORARY_FILE, read: ['a1'] },
    { what: 'the copy aside of a file with wrong content', files: { [BOOKS_FILE]: '{ not json' }, call: 'copy', path: BOOKS_FILE, read: [] },
    { what: 'the copy aside of a temporary file with wrong content', files: { [BOOKS_TEMPORARY_FILE]: '{ not json' }, call: 'copy', path: BOOKS_TEMPORARY_FILE, read: [] },
  ];

  for (const times of ONCE_AND_REPEATEDLY) {
    it.each(cases)(`fails, writing and copying nothing, while $what cannot be reached (${times}×), and reads it on the next call`, async ({ files: stored, call, path, read }) => {
      const { app, files } = createInMemoryApp({ files: stored });
      const store = new BookStore(app.vault.adapter);
      busy(app.vault.adapter, call, path, times);
      const before = new Map(files);

      for (let attempt = 0; attempt < times; attempt++) {
        await expect(store.edit((books) => { books.set('b2', added); })).rejects.toThrow('EBUSY');
        expect(store.isLoaded()).toBe(false);
      }
      expect(files).toEqual(before);
      expect(app.vault.adapter.write).not.toHaveBeenCalled();

      await store.edit((books) => { books.set('b2', added); });
      expect(store.getSnapshot().map((each) => each.id)).toEqual([...read, 'b2']);
      expect(storedIds(files)).toEqual([...read, 'b2']);
      expect(store.get('a1')?.customName ?? null).toBe(read.length > 0 ? 'My Guide' : null);
      expect(copiesIn(files)).toEqual(call === 'copy' ? ['{ not json'] : []);
    });
  }
});

/**
 * A write that could not reach the file leaves the books as they were, in the store and for the next reading, and the
 * next edit writes them.
 */
describe('a books file Atlas could not reach while writing it', () => {
  const cases: { what: string; call: Call; path: string; files: Record<string, string> }[] = [
    { what: 'the data folder made', call: 'mkdir', path: 'atlas-vtt/.atlas-data', files: {} },
    { what: 'the temporary file written', call: 'write', path: BOOKS_TEMPORARY_FILE, files: { [BOOKS_FILE]: STORED } },
    { what: 'the file looked for before it is replaced', call: 'exists', path: BOOKS_FILE, files: { [BOOKS_FILE]: STORED } },
    { what: 'the old file removed', call: 'remove', path: BOOKS_FILE, files: { [BOOKS_FILE]: STORED } },
    { what: 'the temporary file renamed', call: 'rename', path: BOOKS_TEMPORARY_FILE, files: { [BOOKS_FILE]: STORED } },
  ];

  for (const times of ONCE_AND_REPEATEDLY) {
    it.each(cases)(`keeps every book while $what fails (${times}×), and writes them on the next edit`, async ({ call, path, files: stored }) => {
      const { app, files } = createInMemoryApp({ files: stored });
      const store = new BookStore(app.vault.adapter);
      await store.load();
      const held = store.getSnapshot().map((each) => each.id);
      busy(app.vault.adapter, call, path, times);

      for (let attempt = 0; attempt < times; attempt++) {
        await expect(store.edit((books) => { books.set('b2', added); })).rejects.toThrow('EBUSY');
        expect(store.getSnapshot().map((each) => each.id)).toEqual(held);
        expect((await readAfresh(files)).map((each) => each.id)).toEqual(expect.arrayContaining(held));
      }

      await store.edit((books) => { books.set('b2', added); });
      expect(storedIds(files)).toEqual([...held, 'b2']);
      expect(files.has(BOOKS_TEMPORARY_FILE)).toBe(false);
      expect(copiesIn(files)).toEqual([]);
    });
  }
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
    const store = new BookStore(app.vault.adapter);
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
    const store = new BookStore(app.vault.adapter);
    await store.edit((books) => { books.set('b2', added); });
    expect(store.getSnapshot().map((each) => each.id)).toEqual(['a1', 'b2']);
    expect(files.get(BOOKS_FILE)).toBe(newer);
    expect(copiesIn(files)).toEqual([]);
  });
});
