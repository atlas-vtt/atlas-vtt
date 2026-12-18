// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi, BookProvider } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { BookStore } from '../../../src/app/books/BookStore';
import { followCollections } from '../../../src/app/books/libraryBooks';
import { bookCard } from '../../../src/app/packages/components/asset-manager/utils/bookCards';
import { transferToCollection } from '../../../src/app/packages/components/asset-manager/utils/collectionTransferActions';
import { AssetService } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

type Reader = BookProvider & Record<'collectionChanged', ReturnType<typeof vi.fn>>;

function reader(): Reader {
  return {
    id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null,
    subscribe: () => () => undefined, forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
  } as never;
}

/** A library with the collection Monsters, a provider registered through the API, and its book a1 handed in there. */
async function library(): Promise<{ api: AtlasApi; app: ReturnType<typeof createInMemoryApp>['app']; assets: AssetService; provider: Reader; defaultId: string; remove: () => void }> {
  AssetService.resetInstance();
  const { app } = createInMemoryApp();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  await assets.createCollection('Monsters');
  const api = createAtlasApi(app, () => app, '1.0.0');
  const provider = reader();
  const remove = api.books.setProvider(provider);
  await api.books.upsert({ id: 'a1', name: 'Field Guide', collectionId: 'Monsters', coverPath: null, pdfPath: null });
  await BookStore.forApp(app).idle();
  provider.collectionChanged.mockClear();
  return { api, app, assets, provider, defaultId: assets.getDefaultCollectionId(), remove };
}

/** The user's Move to collection… on the cards of `ids`, as the card's menu and a selection's menu run it. */
async function userMoves(app: ReturnType<typeof createInMemoryApp>['app'], ids: readonly string[], target: string): Promise<void> {
  const cards = ids.map((id) => bookCard(app, BookStore.forApp(app).get(id)!, null));
  await transferToCollection({ app, assetService: null, setAssets: vi.fn(), setSelectedAssetIds: vi.fn() }, cards, { id: target, uid: 'u', name: target }, 'move');
}

beforeEach(() => bookProvider.clear());
afterEach(() => { document.body.innerHTML = ''; });

describe('a book the user moves tells its provider it was the user', () => {
  it('for one book', async () => {
    const { app, provider, defaultId } = await library();
    await userMoves(app, ['a1'], defaultId);
    expect(provider.collectionChanged.mock.calls).toEqual([['a1', defaultId, 'user']]);
  });

  it('for several books at once', async () => {
    const { api, app, provider, defaultId } = await library();
    await api.books.upsert({ id: 'b2', name: 'Atlas of Lost Roads', collectionId: 'Monsters', coverPath: null, pdfPath: null });
    await userMoves(app, ['a1', 'b2'], defaultId);
    expect(provider.collectionChanged.mock.calls).toEqual([['a1', defaultId, 'user'], ['b2', defaultId, 'user']]);
  });

  it('into the default collection, also while its provider hands it in an instant before', async () => {
    const { api, app, provider, defaultId } = await library();
    await Promise.all([
      api.books.upsert({ id: 'a1', name: 'Field Guide', collectionId: 'Monsters', coverPath: 'covers/a1.png', pdfPath: null }),
      userMoves(app, ['a1'], defaultId),
    ]);
    expect(provider.collectionChanged.mock.calls).toEqual([['a1', defaultId, 'user']]);
  });
});

describe('a book Atlas places tells its provider it was Atlas', () => {
  it('in its collection renamed while the provider is registered, with the new id', async () => {
    const { app, assets, provider } = await library();
    await assets.renameCollection('Monsters', 'Beasts');
    await followCollections(app);
    expect(provider.collectionChanged.mock.calls).toEqual([['a1', 'Beasts', 'atlas']]);
  });

  it('in the default collection, its collection deleted while no provider was registered, as one registers', async () => {
    const { api, app, assets, defaultId, remove } = await library();
    remove();
    await assets.deleteCollection('Monsters');
    const returning = reader();
    api.books.setProvider(returning);
    await vi.waitFor(() => expect(returning.collectionChanged).toHaveBeenCalled());
    await BookStore.forApp(app).idle();
    expect(returning.collectionChanged.mock.calls).toEqual([['a1', defaultId, 'atlas']]);
  });

  it('where a hand-in names a collection the library does not hold: where the book was, or the default one for a new book', async () => {
    const { api, provider, defaultId } = await library();
    await api.books.upsert({ id: 'a1', name: 'Field Guide', collectionId: 'Gone', coverPath: null, pdfPath: null });
    await api.books.upsert({ id: 'b2', name: 'Atlas of Lost Roads', collectionId: 'Gone', coverPath: null, pdfPath: null });
    expect(provider.collectionChanged.mock.calls).toEqual([['a1', 'Monsters', 'atlas'], ['b2', defaultId, 'atlas']]);
  });

  it('where a hand-in names none for a book whose collection went, or was renamed, since', async () => {
    const { api, assets, provider, defaultId } = await library();
    await api.books.upsert({ id: 'b2', name: 'Atlas of Lost Roads', collectionId: 'Monsters', coverPath: null, pdfPath: null });
    await assets.createCollection('Maps');
    await api.books.upsert({ id: 'c3', name: 'Old Roads', collectionId: 'Maps', coverPath: null, pdfPath: null });
    await assets.deleteCollection('Monsters');
    await assets.renameCollection('Maps', 'Charts');
    for (const [id, name] of [['a1', 'Field Guide'], ['c3', 'Old Roads']]) await api.books.upsert({ id, name, collectionId: null, coverPath: null, pdfPath: null });
    expect(provider.collectionChanged.mock.calls).toEqual([['a1', defaultId, 'atlas'], ['c3', 'Charts', 'atlas']]);
  });
});
