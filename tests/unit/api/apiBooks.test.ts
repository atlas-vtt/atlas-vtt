// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi, BookProvider } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { BOOKS_FILE, serializeBooks } from '../../../src/app/books/booksFile';
import type { BookAsset } from '../../../src/app/books/bookTypes';
import { isLibraryFile } from '../../../src/app/services/library/libraryPaths';
import { AssetService } from '../../../src/app/services/AssetService';
import { renameBookTo, setTagsOfBooks } from '../../../src/app/books/libraryBooks';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const INDEX = 'atlas-vtt/.atlas-data/assets-metadata.json';

const stored: BookAsset = {
  id: 'a1', type: 'book', name: 'Guide', customName: null, collection: 'Default', collectionUid: null, tags: [],
  createdAt: 1, modifiedAt: 2, coverPath: null, pdfPath: 'Books/Guide.pdf', aspect: null, provider: 'reader',
};

function provider(fields: Partial<BookProvider> = {}): BookProvider & { [K in 'collectionChanged' | 'forget']: ReturnType<typeof vi.fn> } {
  return {
    id: 'reader',
    open: vi.fn(), add: vi.fn(), drop: vi.fn(),
    status: vi.fn(() => null),
    subscribe: vi.fn(() => () => undefined),
    forget: vi.fn(async () => undefined),
    collectionChanged: vi.fn(),
    ...fields,
  } as never;
}

async function setup(): Promise<{ api: AtlasApi; files: Map<string, string>; collection: string; open: ReturnType<typeof vi.fn>; app: ReturnType<typeof createInMemoryApp>['app'] }> {
  const { app, files } = createInMemoryApp();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = (await assets.createCollection('Bestiary')).id;
  const open = vi.fn();
  return { api: createAtlasApi(app, () => app, '1.0.0', { openAssetManager: open, openStartPage: () => Promise.resolve(null) }), files, collection, open, app };
}

beforeEach(() => Reflect.set(AssetService, 'instance', null));
afterEach(() => bookProvider.clear());

describe('books.setProvider', () => {
  it('registers a provider until it takes itself back, and ignores what is no provider', async () => {
    const { api } = await setup();
    expect(api.books.setProvider({ id: 'reader' } as never)()).toBeUndefined();
    expect(bookProvider.get()).toBeNull();
    const remove = api.books.setProvider(provider());
    expect(bookProvider.get()?.id).toBe('reader');
    remove();
    expect(bookProvider.get()).toBeNull();
  });
});

describe('what a provider says of its books', () => {
  it('passes on that a book is new, and nothing of it for any other answer', async () => {
    const { api } = await setup();
    const answers = new Map<string, unknown>([['a1', { line: '', progress: null, unopened: true }], ['a2', { line: '', progress: null, unopened: 'yes' }], ['a3', { line: '', progress: null }]]);
    api.books.setProvider(provider({ status: (id: string) => answers.get(id) as never }));
    expect(bookProvider.get()?.status('a1')).toEqual({ line: '', progress: null, unopened: true });
    expect(bookProvider.get()?.status('a2')).toEqual({ line: '', progress: null });
    expect(bookProvider.get()?.status('a3')).toEqual({ line: '', progress: null });
  });

  it('passes on the books a provider is adding, and offers none for a provider that adds none', async () => {
    const { api } = await setup();
    api.books.setProvider(provider());
    expect(bookProvider.get()?.pending).toBeUndefined();
    const adds = [{ key: 'k1', name: 'Field Guide', collectionId: 'Bestiary', progress: 0.4, bookId: null }];
    api.books.setProvider(provider({ pending: () => adds }));
    expect(bookProvider.get()?.pending?.()).toEqual(adds);
  });

  it('offers showing a book in Atlas\'s host only for a provider that shows books, with its remover, and keeps their failures its own', async () => {
    const { api } = await setup();
    api.books.setProvider(provider());
    expect(bookProvider.get()?.show).toBeUndefined();
    const removed = vi.fn();
    const show = vi.fn(() => removed);
    api.books.setProvider(provider({ show }));
    const host = document.createElement('div');
    const remove = bookProvider.get()?.show?.('a1', host);
    expect(show).toHaveBeenCalledWith('a1', host);
    remove?.();
    expect(removed).toHaveBeenCalledTimes(1);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    api.books.setProvider(provider({ show: () => () => { throw new Error('provider bug'); } }));
    expect(() => bookProvider.get()?.show?.('a1', host)()).not.toThrow();
    api.books.setProvider(provider({ show: () => { throw new Error('provider bug'); } }));
    expect(() => bookProvider.get()?.show?.('a1', host)()).not.toThrow();
  });

  it('offers a search of the books\' text in Atlas\'s host only for a provider that searches, with its remover, and keeps their failures its own', async () => {
    const { api } = await setup();
    api.books.setProvider(provider());
    expect(bookProvider.get()?.search).toBeUndefined();
    const removed = vi.fn();
    const search = vi.fn(() => removed);
    api.books.setProvider(provider({ search }));
    const host = document.createElement('div');
    const remove = bookProvider.get()?.search?.('lantern', 'Bestiary', host);
    expect(search).toHaveBeenCalledWith('lantern', 'Bestiary', host);
    remove?.();
    expect(removed).toHaveBeenCalledTimes(1);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    api.books.setProvider(provider({ search: () => () => { throw new Error('provider bug'); } }));
    expect(() => bookProvider.get()?.search?.('lantern', 'Bestiary', host)()).not.toThrow();
    api.books.setProvider(provider({ search: () => { throw new Error('provider bug'); } }));
    expect(() => bookProvider.get()?.search?.('lantern', 'Bestiary', host)()).not.toThrow();
  });

  it('passes on the shape of a cover being added once the provider gives it, and none for what is no shape', async () => {
    const { api } = await setup();
    const add = (aspect: unknown): unknown => ({ key: 'k1', name: 'Field Guide', collectionId: 'Bestiary', progress: 0.6, bookId: 'b1', aspect });
    let answer: unknown[] = [];
    api.books.setProvider(provider({ pending: () => answer as never }));
    answer = [add(0.7)];
    expect(bookProvider.get()?.pending?.()[0]?.aspect).toBe(0.7);
    for (const none of [null, undefined, 0, -1, Number.NaN, '0.7']) {
      answer = [add(none)];
      expect(bookProvider.get()?.pending?.()[0]).not.toHaveProperty('aspect');
    }
  });

  it('forwards book bookmarks, returns [] when omitted or malformed, and keeps failures its own', async () => {
    const { api } = await setup();
    api.books.setProvider(provider());
    expect(await bookProvider.get()?.bookmarks?.()).toEqual([]);

    const valid = [
      { bookId: 'a1', page: 5, name: ' Sunken Shrine ' },
      { bookId: 'a1', page: 12, name: '' },
      { bookId: '', page: 1, name: 'No book' },
      { bookId: 'a1', page: 0, name: 'Zero page' },
      { bookId: 'a1', page: 2.5, name: 'Non-integer' },
      { bookId: 'a1', page: 3, name: 42 },
    ];
    api.books.setProvider(provider({ bookmarks: async () => valid as never }));
    expect(await bookProvider.get()?.bookmarks?.()).toEqual([
      { bookId: 'a1', page: 5, name: 'Sunken Shrine' },
      { bookId: 'a1', page: 12, name: '' },
    ]);

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    api.books.setProvider(provider({ bookmarks: () => { throw new Error('provider bug'); } }));
    expect(await bookProvider.get()?.bookmarks?.()).toEqual([]);
    api.books.setProvider(provider({ bookmarks: async () => { throw new Error('provider bug'); } }));
    expect(await bookProvider.get()?.bookmarks?.()).toEqual([]);
    api.books.setProvider(provider({ bookmarks: async () => 'not-a-list' as never }));
    expect(await bookProvider.get()?.bookmarks?.()).toEqual([]);
    vi.restoreAllMocks();
  });
});

describe('a provider\'s failures', () => {
  const raise = (): never => { throw new Error('provider bug'); };
  const reject = async (): Promise<never> => { throw new Error('provider bug'); };
  const hostile = { get line(): string { return raise(); } };

  /** The provider as Atlas holds it, made from `fields`, with what it logged. */
  function held(fields: Record<string, unknown>): { provider: BookProvider; logged: ReturnType<typeof vi.spyOn> } {
    const api = createAtlasApi({} as never, () => ({}) as never, '1.0.0');
    api.books.setProvider({ ...provider(), ...fields } as never);
    return { provider: bookProvider.get()!, logged: vi.spyOn(console, 'error').mockImplementation(() => undefined) };
  }

  afterEach(() => vi.restoreAllMocks());

  const calls: [string, (provider: BookProvider) => unknown][] = [
    ['open', (each) => each.open('a1')],
    ['add', (each) => each.add('Bestiary')],
    ['drop', (each) => each.drop(new File([], 'Guide.pdf'), 'Bestiary')],
    ['collectionChanged', (each) => each.collectionChanged('a1', 'Bestiary', 'user')],
    ['forget', (each) => each.forget('a1')],
  ];

  it.each(calls)('stay its own when %s throws or rejects', async (name, call) => {
    for (const failing of [raise, reject]) {
      const { provider: each, logged } = held({ [name]: failing });
      await expect(Promise.resolve().then(() => call(each))).resolves.toBeUndefined();
      await new Promise((settle) => setTimeout(settle, 0));
      expect(logged).toHaveBeenCalledWith(expect.stringContaining(name), expect.objectContaining({ message: 'provider bug' }));
      vi.restoreAllMocks();
    }
  });

  it('answer no status for one that throws, is no status or cannot be read', () => {
    for (const status of [raise, () => 'Reading', () => hostile]) expect(held({ status }).provider.status('a1')).toBeNull();
    expect(held({ status: () => ({ line: 'Reading', progress: 2 }) }).provider.status('a1')).toEqual({ line: 'Reading', progress: 1 });
  });

  it('answer no menu rows for a menu that throws or rows that are none, and keep a row\'s own failure', async () => {
    for (const menu of [raise, () => 'rows', () => [{ title: 'Read again', icon: 'refresh' }], () => [{ get title(): string { return raise(); } }]]) expect(held({ menu }).provider.menu?.('a1')).toEqual([]);
    for (const run of [raise, reject]) {
      const { provider: each, logged } = held({ menu: () => [{ title: 'Read again', icon: 'refresh', run }] });
      expect(() => each.menu?.('a1')[0]?.run()).not.toThrow();
      await new Promise((settle) => setTimeout(settle, 0));
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('menu row'), expect.objectContaining({ message: 'provider bug' }));
      vi.restoreAllMocks();
    }
  });

  it('answer no books being added for a list that throws or is none, and only the adds that are whole', () => {
    for (const pending of [raise, () => 'adds', () => hostile]) expect(held({ pending }).provider.pending?.()).toEqual([]);
    const adds = [
      { key: 'k1', name: ' Field Guide ', collectionId: 'Bestiary', progress: 1.4, bookId: 'a1' },
      { key: 'k2', name: 'Bestiary', collectionId: 'Bestiary', progress: Number.NaN },
      { key: '', name: 'No key', collectionId: 'Bestiary', progress: null },
      { key: 'k3', name: '  ', collectionId: 'Bestiary', progress: null },
      { key: 'k4', name: 'No collection', collectionId: null, progress: null },
    ];
    expect(held({ pending: () => adds }).provider.pending?.()).toEqual([
      { key: 'k1', name: 'Field Guide', collectionId: 'Bestiary', progress: 1, bookId: 'a1' },
      { key: 'k2', name: 'Bestiary', collectionId: 'Bestiary', progress: null, bookId: null },
    ]);
  });

  it('follow nothing from a subscribe that throws, and stop following without its failure', () => {
    expect(() => held({ subscribe: raise }).provider.subscribe(() => undefined)()).not.toThrow();
    expect(() => held({ subscribe: () => raise }).provider.subscribe(() => undefined)()).not.toThrow();
  });
});

describe('books.upsert', () => {
  it('rejects while no provider is registered, and input that is no book', async () => {
    const { api, collection } = await setup();
    await expect(api.books.upsert({ id: 'a1', name: 'Guide', collectionId: collection, coverPath: null, pdfPath: null })).rejects.toThrow('no book provider');
    api.books.setProvider(provider());
    await expect(api.books.upsert({ id: '', name: 'Guide', collectionId: collection, coverPath: null, pdfPath: null })).rejects.toThrow('no id');
  });

  it('puts the provider\'s book into the collection it names, listed with what it said', async () => {
    const { api, collection } = await setup();
    const reader = provider();
    api.books.setProvider(reader);
    await api.books.upsert({ id: 'a1', name: ' Field Guide ', collectionId: collection, coverPath: 'covers/a1.png', pdfPath: 'Books/Field Guide.pdf' });
    expect(await api.books.list()).toEqual([{ id: 'a1', name: 'Field Guide', collectionId: collection, tags: [], coverPath: 'covers/a1.png', pdfPath: 'Books/Field Guide.pdf', aspect: null, provider: 'reader' }]);
    expect(reader.collectionChanged).not.toHaveBeenCalled();
    expect(Object.isFrozen((await api.books.list())[0])).toBe(true);
  });

  it('answers a collection the library does not hold with the one the book went to', async () => {
    const { api, app } = await setup();
    const reader = provider();
    api.books.setProvider(reader);
    await api.books.upsert({ id: 'a1', name: 'Guide', collectionId: 'Gone', coverPath: null, pdfPath: null });
    const defaultId = AssetService.getInstance(app).getDefaultCollectionId();
    expect((await api.books.list())[0]?.collectionId).toBe(defaultId);
    expect(reader.collectionChanged).toHaveBeenCalledWith('a1', defaultId, 'atlas');
  });

  it('keeps a book where it is when the provider names no collection, and puts a new one in the default collection', async () => {
    const { api, app, collection } = await setup();
    const reader = provider();
    api.books.setProvider(reader);
    await api.books.upsert({ id: 'a1', name: 'Guide', collectionId: null, coverPath: null, pdfPath: null });
    await api.books.upsert({ id: 'b2', name: 'Atlas', collectionId: collection, coverPath: null, pdfPath: null });
    await api.books.upsert({ id: 'b2', name: 'Atlas', collectionId: null, coverPath: 'covers/b2.png', pdfPath: null });
    expect((await api.books.list()).map((book) => [book.id, book.collectionId, book.coverPath])).toEqual([
      ['a1', AssetService.getInstance(app).getDefaultCollectionId(), null],
      ['b2', collection, 'covers/b2.png'],
    ]);
    expect(reader.collectionChanged).not.toHaveBeenCalled();
  });

  it('keeps the user\'s name and tags for a book whichever provider hands it in', async () => {
    const { api, app, collection } = await setup();
    api.books.setProvider(provider());
    await api.books.upsert({ id: 'a1', name: 'Guide', collectionId: collection, coverPath: null, pdfPath: null });
    await renameBookTo(app, 'a1', 'Monster Manual');
    await setTagsOfBooks(app, [{ id: 'a1', tags: ['Bestiary'] }]);
    api.books.setProvider(provider({ id: 'other-reader' }));
    await api.books.upsert({ id: 'a1', name: 'Field Guide', collectionId: collection, coverPath: null, pdfPath: null });
    expect((await api.books.list()).map((book) => [book.name, book.tags, book.provider])).toEqual([['Monster Manual', ['Bestiary'], 'other-reader']]);
  });

  it('leaves a held book where it is, with its name and tags, for an upsert naming no collection, and says nothing back', async () => {
    const { api, app, collection } = await setup();
    const reader = provider();
    api.books.setProvider(reader);
    await api.books.upsert({ id: 'a1', name: 'Guide', collectionId: collection, coverPath: null, pdfPath: null });
    await renameBookTo(app, 'a1', 'Monster Manual');
    await setTagsOfBooks(app, [{ id: 'a1', tags: ['Bestiary'] }]);
    await new Promise((settle) => setTimeout(settle, 0));
    reader.collectionChanged.mockClear();

    await api.books.upsert({ id: 'a1', name: 'Field Guide', collectionId: null, coverPath: 'covers/a1.png', pdfPath: null });

    expect((await api.books.list()).map((book) => [book.collectionId, book.name, book.tags, book.coverPath])).toEqual([[collection, 'Monster Manual', ['Bestiary'], 'covers/a1.png']]);
    expect(reader.collectionChanged).not.toHaveBeenCalled();
  });

  it('removes only the registered provider\'s own books, and nothing while none is registered', async () => {
    const { api, collection } = await setup();
    const remove = api.books.setProvider(provider());
    await api.books.upsert({ id: 'a1', name: 'Guide', collectionId: collection, coverPath: null, pdfPath: null });
    remove();
    await expect(api.books.remove('a1')).rejects.toThrow('no book provider');
    api.books.setProvider(provider({ id: 'other-reader' }));
    await api.books.remove('a1');
    expect((await api.books.list()).map((book) => book.id)).toEqual(['a1']);
  });

  it('removes a book, and skips an id that names none', async () => {
    const { api, collection } = await setup();
    api.books.setProvider(provider());
    await api.books.upsert({ id: 'a1', name: 'Guide', collectionId: collection, coverPath: null, pdfPath: null });
    await api.books.remove('nothing');
    await api.books.remove('a1');
    expect(await api.books.list()).toEqual([]);
  });
});

describe('a book\'s cover shape', () => {
  it('is kept with the book as an upsert gives it, kept where an upsert leaves it out, and taken away by null', async () => {
    const { api, collection, files } = await setup();
    api.books.setProvider(provider());
    const hand = (fields: object): Promise<void> => api.books.upsert({ id: 'a1', name: 'Guide', collectionId: collection, coverPath: 'covers/a1.png', pdfPath: null, ...fields });
    await hand({});
    expect((await api.books.list())[0]?.aspect).toBeNull();
    await hand({ aspect: 0.7 });
    expect((await api.books.list())[0]?.aspect).toBe(0.7);
    expect(JSON.parse(files.get(BOOKS_FILE) ?? '{}').books[0].aspect).toBe(0.7);
    await hand({ workedAt: 5 });
    expect((await api.books.list())[0]?.aspect).toBe(0.7);
    await hand({ aspect: null });
    expect((await api.books.list())[0]?.aspect).toBeNull();
    await expect(hand({ aspect: 0 })).rejects.toThrow('aspect');
  });

  it('is read back from the books file, and none where the file holds none or no shape', async () => {
    const shaped = { ...stored, id: 'a2', aspect: 0.75 };
    const { app } = createInMemoryApp({ files: { [BOOKS_FILE]: serializeBooks([stored, shaped, { ...stored, id: 'a3', aspect: -1 }]) } });
    const api = createAtlasApi(app, () => app, '1.0.0');
    expect((await api.books.list()).map((book) => [book.id, book.aspect])).toEqual([['a1', null], ['a2', 0.75], ['a3', null]]);
  });
});

describe('books.list', () => {
  it('names the books Atlas holds once it has read them, before any upsert', async () => {
    const { app, files } = createInMemoryApp({ files: { [BOOKS_FILE]: serializeBooks([stored]) } });
    const api = createAtlasApi(app, () => app, '1.0.0');
    expect((await api.books.list()).map((book) => [book.id, book.name, book.provider])).toEqual([['a1', 'Guide', 'reader']]);
    expect(files.get(BOOKS_FILE)).toBe(serializeBooks([stored]));
  });
});

describe('where books are kept, for older Atlas versions', () => {
  it('keeps them out of the asset index and every library file, in a hidden file no older Atlas reads', async () => {
    const { api, files, collection, app } = await setup();
    api.books.setProvider(provider());
    await api.books.upsert({ id: 'guide-pdf-sha', name: 'Guide', collectionId: collection, coverPath: null, pdfPath: 'Books/Guide.pdf' });
    await AssetService.getInstance(app).refreshMetadata();

    const index = JSON.parse(files.get(INDEX)!) as { assets: Record<string, { type: string }> };
    expect(Object.values(index.assets).map((asset) => asset.type)).not.toContain('book');
    expect([...files.keys()].filter((path) => path.startsWith('atlas-vtt/collections/') && files.get(path)?.includes('guide-pdf-sha'))).toEqual([]);
    expect(isLibraryFile(BOOKS_FILE)).toBe(false);
    expect(app.vault.getFiles().map((file) => file.path)).not.toContain(BOOKS_FILE);
    expect(JSON.parse(files.get(BOOKS_FILE)!).books.map((book: { id: string }) => book.id)).toEqual(['guide-pdf-sha']);
  });
});

describe('assetManager.open', () => {
  it('opens the asset manager on a tab it knows, else where it was left', async () => {
    const { api, open } = await setup();
    api.assetManager.open('books');
    api.assetManager.open('nowhere' as never);
    api.assetManager.open();
    expect(open.mock.calls).toEqual([['books', undefined], [undefined, undefined], [undefined, undefined]]);
  });
});

it('does nothing with books once Atlas unloaded', async () => {
  const api = createAtlasApi({} as never, () => null, '1.0.0');
  expect(api.books.setProvider(provider())()).toBeUndefined();
  expect(bookProvider.get()).toBeNull();
  expect(await api.books.list()).toEqual([]);
  await expect(api.books.upsert({ id: 'a', name: 'n', collectionId: 'c', coverPath: null, pdfPath: null })).rejects.toThrow('unloaded');
});
