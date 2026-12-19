// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { BookProvider } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { BookStore } from '../../../src/app/books/BookStore';
import { followCollections } from '../../../src/app/books/libraryBooks';
import { AssetService } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const INDEX = 'atlas-vtt/.atlas-data/assets-metadata.json';

function reader(): BookProvider & { collectionChanged: ReturnType<typeof vi.fn> } {
  return {
    id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null,
    subscribe: () => () => undefined, forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
  } as never;
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

/** A library with books in three collections, its files as they stand on disk. */
async function libraryOnDisk(): Promise<Map<string, string>> {
  const { app, files } = createInMemoryApp({ folders: ['atlas-vtt/collections'] });
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  for (const name of ['Monsters', 'Dragons', 'Spells']) await assets.createCollection(name);
  const api = createAtlasApi(app, () => app, '1.0.0');
  api.books.setProvider(reader());
  for (const [id, collectionId] of [['a1', 'Monsters'], ['b2', 'Dragons'], ['c3', 'Spells']]) {
    await api.books.upsert({ id: id!, name: `Book ${id}`, collectionId: collectionId!, coverPath: null, pdfPath: null });
  }
  await BookStore.forApp(app).idle();
  return new Map(files);
}

beforeEach(() => {
  AssetService.resetInstance();
  bookProvider.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

it('keeps every book in its collection when Atlas starts with an unreadable index and its provider registers before the vault is listed', async () => {
  const disk = await libraryOnDisk();
  const index = disk.get(INDEX)!;
  disk.set(INDEX, index.slice(0, Math.floor(index.length / 2)));
  AssetService.resetInstance();
  bookProvider.clear();

  const { app } = createInMemoryApp({ files: Object.fromEntries(disk), folders: ['atlas-vtt/collections', 'atlas-vtt/collections/Monsters', 'atlas-vtt/collections/Dragons', 'atlas-vtt/collections/Spells'] });
  // Obsidian has not listed the vault yet when plugins load.
  const ready: Array<() => void> = [];
  app.workspace.layoutReady = false;
  app.workspace.onLayoutReady = vi.fn((callback: () => void) => { if (app.workspace.layoutReady) callback(); else ready.push(callback); });
  const provider = reader();
  createAtlasApi(app, () => app, '1.0.0').books.setProvider(provider);
  // The index is loaded (rebuilt, as it could not be read); whatever books placed against it now has run.
  await AssetService.getInstance(app).initialize();
  await settle();
  await BookStore.forApp(app).idle();

  app.workspace.layoutReady = true;
  for (const callback of ready.splice(0)) callback();
  await AssetService.getInstance(app).vaultChecked();
  await followCollections(app);
  await BookStore.forApp(app).idle();
  await settle();

  const where = Object.fromEntries(BookStore.forApp(app).getSnapshot().map((book) => [book.id, book.collection]));
  expect(where).toEqual({ a1: 'Monsters', b2: 'Dragons', c3: 'Spells' });
  expect(provider.collectionChanged).not.toHaveBeenCalled();
});
