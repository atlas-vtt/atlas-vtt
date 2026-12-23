// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi, BookProvider } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { BOOKS_FILE, BOOKS_TEMPORARY_FILE, serializeBooks } from '../../../src/app/books/booksFile';
import type { BookAsset } from '../../../src/app/books/bookTypes';
import { BookStore } from '../../../src/app/books/BookStore';
import { followCollections, moveBooksTo } from '../../../src/app/books/libraryBooks';
import { AssetService } from '../../../src/app/services/AssetService';
import { createInMemoryApp, interceptWrites } from '../../mocks/inMemoryVault';

// Workers and canvases do not exist in jsdom; the conversion itself is covered by the image pipeline's tests.
const convert = vi.hoisted(() => vi.fn());
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertTokenArt: convert, optimizeUpload: convert }));

/** The first bytes of a 2×3 PNG: enough for Atlas to read its header. */
function png(): ArrayBuffer {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 3]);
  return bytes.buffer;
}

const stored: BookAsset = {
  id: 'a1', type: 'book', name: 'Guide', customName: null, collection: 'Gone', collectionUid: null, tags: [],
  createdAt: 1, modifiedAt: 2, coverPath: null, pdfPath: 'Books/Guide.pdf', aspect: null, provider: 'reader',
};

function provider(): BookProvider & Record<'collectionChanged', ReturnType<typeof vi.fn>> {
  return {
    id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null,
    subscribe: () => () => undefined, forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
  } as never;
}

/**
 * Atlas with its API, and `unload`, which takes Atlas away as its plugin's unload does: from then on the API's
 * running check says no, the provider leaves and the books store is released.
 */
async function atlas(files: Record<string, string> = {}): Promise<{ api: AtlasApi; app: App; assets: AssetService; collection: string; vault: Map<string, string>; unload: () => void }> {
  const made = createInMemoryApp({ files });
  const assets = AssetService.getInstance(made.app);
  await assets.initialize();
  const collection = (await assets.createCollection('Bestiary')).id;
  let running: App | null = made.app;
  const api = createAtlasApi(made.app, () => running, '1.0.0');
  const unload = (): void => {
    running = null;
    bookProvider.clear();
    BookStore.release(made.app);
  };
  return { api, app: made.app, assets, collection, vault: made.files, unload };
}

/** Has the next conversion of art take Atlas away before it answers, as an unload during a worker's conversion does. */
function unloadWhileConverting(unload: () => void): void {
  convert.mockImplementationOnce(async (file: File) => {
    unload();
    return { image: new Blob([`converted:${file.type}`]), thumbnail: new Blob(['thumbnail']), preview: null };
  });
}

const storedArt = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/'));

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  convert.mockReset();
  convert.mockImplementation(async (file: File) => ({ image: new Blob([`converted:${file.type}`]), thumbnail: new Blob(['thumbnail']), preview: null }));
});
afterEach(() => {
  bookProvider.clear();
  vi.restoreAllMocks();
});

describe('a call Atlas unloaded under, while it awaited', () => {
  /** A provider registered as Atlas registers it, once the books it placed at once are written. */
  async function registered(api: AtlasApi, app: App): Promise<ReturnType<typeof provider>> {
    const reader = provider();
    api.books.setProvider(reader);
    await vi.waitFor(() => expect(BookStore.forApp(app).isLoaded()).toBe(true));
    await BookStore.forApp(app).idle();
    return reader;
  }

  it('books.upsert writes no books file and tells the provider nothing', async () => {
    const { api, app, assets, vault, unload } = await atlas();
    const reader = await registered(api, app);
    vi.spyOn(assets, 'initialize').mockImplementationOnce(async () => unload());
    await expect(api.books.upsert({ id: 'b2', name: 'Atlas of Roads', collectionId: 'Nowhere', coverPath: null, pdfPath: null })).rejects.toThrow('unloaded');
    expect(vault.has(BOOKS_FILE)).toBe(false);
    expect(reader.collectionChanged).not.toHaveBeenCalled();
  });

  it('books.upsert tells the provider nothing of a book written as Atlas unloaded', async () => {
    const { api, app, unload } = await atlas();
    const reader = await registered(api, app);
    interceptWrites(app.vault.adapter, 'write', (path) => { if (path === BOOKS_TEMPORARY_FILE) unload(); });
    await expect(api.books.upsert({ id: 'b2', name: 'Atlas of Roads', collectionId: 'Nowhere', coverPath: null, pdfPath: null })).rejects.toThrow('unloaded');
    expect(reader.collectionChanged).not.toHaveBeenCalled();
  });

  it('books.setProvider places no books once Atlas unloaded while it read the library', async () => {
    const text = serializeBooks([stored]);
    const { api, assets, vault, unload } = await atlas({ [BOOKS_FILE]: text });
    const logged = vi.spyOn(console, 'error');
    vi.spyOn(assets, 'initialize').mockImplementationOnce(async () => unload());
    const reader = provider();
    api.books.setProvider(reader);
    await vi.waitFor(() => expect(assets.initialize).toHaveBeenCalled());
    await new Promise((resolve) => { window.setTimeout(resolve, 50); });
    expect(vault.get(BOOKS_FILE)).toBe(text);
    expect(reader.collectionChanged).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });

  it('books.list answers no books', async () => {
    const { api, app, unload } = await atlas({ [BOOKS_FILE]: serializeBooks([stored]) });
    interceptWrites(app.vault.adapter, 'read', (path) => { if (path === BOOKS_FILE) unload(); });
    await expect(api.books.list()).resolves.toEqual([]);
  });

  it('books.list copies no books file aside that it read as Atlas unloaded', async () => {
    const { api, app, vault, unload } = await atlas({ [BOOKS_FILE]: '{ not json' });
    interceptWrites(app.vault.adapter, 'read', (path) => { if (path === BOOKS_FILE) unload(); });
    await expect(api.books.list()).resolves.toEqual([]);
    expect([...vault.keys()].filter((path) => path.includes('books'))).toEqual([BOOKS_FILE]);
  });

  /** Each call, made while Atlas runs, with the unload landing while the store reads the books file. */
  const whileReading: { call: string; make: (api: AtlasApi) => Promise<unknown> }[] = [
    { call: 'books.upsert', make: (api) => api.books.upsert({ id: 'b2', name: 'Atlas of Roads', collectionId: null, coverPath: null, pdfPath: null }).catch(() => undefined) },
    { call: 'books.remove', make: (api) => api.books.remove('a1') },
    { call: 'books.setProvider', make: async (api) => { api.books.setProvider(provider()); } },
  ];

  it.each(whileReading)('$call writes nothing once Atlas unloaded while the store read the books file', async ({ make }) => {
    const text = serializeBooks([stored]);
    const { api, app, vault, unload } = await atlas({ [BOOKS_FILE]: text });
    bookProvider.set(provider());
    interceptWrites(app.vault.adapter, 'read', (path) => { if (path === BOOKS_FILE) unload(); });
    await make(api);
    await vi.waitFor(() => expect(app.vault.adapter.read).toHaveBeenCalledWith(BOOKS_FILE));
    await new Promise((resolve) => { window.setTimeout(resolve, 50); });
    expect(vault.get(BOOKS_FILE)).toBe(text);
    expect(vault.has(BOOKS_TEMPORARY_FILE)).toBe(false);
  });

  it('books.remove writes nothing once Atlas unloaded while an earlier edit was written', async () => {
    const { api, app, vault, unload } = await atlas({ [BOOKS_FILE]: serializeBooks([stored, { ...stored, id: 'b2' }]) });
    bookProvider.set(provider());
    interceptWrites(app.vault.adapter, 'write', (path) => { if (path === BOOKS_TEMPORARY_FILE) unload(); });
    const first = api.books.remove('a1');
    const waiting = api.books.remove('b2');
    await Promise.all([first, waiting]);
    expect((JSON.parse(vault.get(BOOKS_FILE)!) as { books: BookAsset[] }).books.map((book) => book.id)).toEqual(['b2']);
  });

  /** The asset manager's own calls, whose view Atlas's unload takes down while they await the library. */
  const ofTheAssetManager: { call: string; make: (app: App) => Promise<void> }[] = [
    { call: 'followCollections', make: (app) => followCollections(app) },
    { call: 'moveBooksTo', make: (app) => moveBooksTo(app, ['a1'], AssetService.getInstance(app).getDefaultCollectionId()) },
  ];

  it.each(ofTheAssetManager)('$call writes nothing once Atlas unloaded while it read the library', async ({ make }) => {
    const text = serializeBooks([stored]);
    const { app, assets, vault, unload } = await atlas({ [BOOKS_FILE]: text });
    bookProvider.set(provider());
    vi.spyOn(assets, 'initialize').mockImplementationOnce(async () => unload());
    await make(app).catch(() => undefined);
    expect(vault.get(BOOKS_FILE)).toBe(text);
  });

  it('libraryTokens.create writes no art and makes no token', async () => {
    const { api, app, assets, collection, vault, unload } = await atlas();
    unloadWhileConverting(unload);
    await expect(api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() })).rejects.toThrow('unloaded');
    expect(storedArt(vault)).toEqual([]);
    expect((await assets.getTokenAssets()).map((token) => token.name)).toEqual([]);
    expect(app.workspace.trigger).not.toHaveBeenCalledWith('atlas-vtt:refresh-assets');
  });

  it('libraryTokens.update writes no art and leaves the token as it was', async () => {
    const { api, app, assets, collection, vault, unload } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    const art = storedArt(vault).map((path) => [path, vault.get(path)]);
    vi.mocked(app.workspace.trigger).mockClear();
    unloadWhileConverting(unload);
    await expect(api.libraryTokens.update(made.id, { name: 'Sea Hag', image: png() })).rejects.toThrow('unloaded');
    expect(storedArt(vault).map((path) => [path, vault.get(path)])).toEqual(art);
    expect((await assets.getAssetById(made.id))?.name).toBe('Hag');
    expect(app.workspace.trigger).not.toHaveBeenCalledWith('atlas-vtt:refresh-assets');
  });

  it('libraryTokens.remove deletes nothing', async () => {
    const { api, assets, collection, unload } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    vi.spyOn(assets, 'getAssets').mockImplementationOnce(async () => {
      unload();
      return [await assets.getAssetById(made.id)].flatMap((asset) => asset ?? []);
    });
    await expect(api.libraryTokens.remove([made.id])).resolves.toBeUndefined();
    expect(await assets.getAssetById(made.id)).not.toBeNull();
  });

  it('libraryTokens.list rejects', async () => {
    const { api, assets, collection, unload } = await atlas();
    vi.spyOn(assets, 'getCollections').mockImplementationOnce(async () => {
      unload();
      return assets.loadedCollections();
    });
    await expect(api.libraryTokens.list(collection)).rejects.toThrow('unloaded');
  });

  it('libraryTokens.create stops after registeredTags if Atlas unloads', async () => {
    const { api, assets, collection, vault, unload } = await atlas();
    const originalCreateTag = assets.createTag.bind(assets);
    vi.spyOn(assets, 'createTag').mockImplementationOnce(async (...args) => {
      const tag = await originalCreateTag(...args);
      unload();
      return tag;
    });
    await expect(api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), tags: ['Undead'] })).rejects.toThrow('unloaded');
    expect(storedArt(vault)).toEqual([]);
    expect(await assets.getTokenAssets()).toEqual([]);
  });

  it('libraryTokens.update stops after registeredTags if Atlas unloads', async () => {
    const { api, assets, collection, unload } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    const origUpdateTag = assets.createTag.bind(assets);
    vi.spyOn(assets, 'createTag').mockImplementationOnce(async (...args) => {
      const tag = await origUpdateTag(...args);
      unload();
      return tag;
    });
    await expect(api.libraryTokens.update(made.id, { name: 'Sea Hag', tags: ['Boss'] })).rejects.toThrow('unloaded');
    expect((await assets.getAssetById(made.id))?.name).toBe('Hag');
  });
});
