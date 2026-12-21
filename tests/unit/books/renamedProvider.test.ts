// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { BookProvider } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { BOOKS_FILE, serializeBooks } from '../../../src/app/books/booksFile';
import type { BookAsset } from '../../../src/app/books/bookTypes';
import { AssetService } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

/** Atlas Books, the companion plugin, and the id it had before its listing. */
const BOOKS = 'atlas-books';
const FORMER = 'atlas-statblock-importer';

const recorded = (id: string, provider: string): BookAsset => ({
  id, type: 'book', name: 'Guide', customName: null, collection: 'Default', collectionUid: null, tags: [],
  createdAt: 1, modifiedAt: 2, coverPath: null, pdfPath: 'Books/Guide.pdf', aspect: null, provider,
});

const provider = (id: string): BookProvider => ({
  id, open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: vi.fn(() => null), subscribe: vi.fn(() => () => undefined), forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
}) as never;

async function atlasWith(books: readonly BookAsset[]): Promise<{ api: ReturnType<typeof createAtlasApi>; files: Map<string, string>; collection: string }> {
  const { app, files } = createInMemoryApp({ files: { [BOOKS_FILE]: serializeBooks(books) } });
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = (await assets.createCollection('Bestiary')).id;
  return { api: createAtlasApi(app, () => app, '1.0.0', { openAssetManager: vi.fn(), openStartPage: () => Promise.resolve(null) }), files, collection };
}

const storedProviders = (files: Map<string, string>): string[] => (JSON.parse(files.get(BOOKS_FILE) ?? '{"books":[]}') as { books: BookAsset[] }).books.map((book) => book.provider);

beforeEach(() => Reflect.set(AssetService, 'instance', null));
afterEach(() => bookProvider.clear());

describe('books recorded under the companion\'s former id', () => {
  it('are Atlas Books\' books: listed under its id, its own to remove, and written under its id with the next change', async () => {
    const { api, files, collection } = await atlasWith([recorded('a1', FORMER), recorded('a2', FORMER), recorded('o1', 'another-reader')]);
    expect((await api.books.list()).map((book) => [book.id, book.provider])).toEqual([['a1', BOOKS], ['a2', BOOKS], ['o1', 'another-reader']]);
    api.books.setProvider(provider(BOOKS));
    await api.books.remove('a2');
    await api.books.remove('o1');
    await api.books.upsert({ id: 'a1', name: 'Guide', collectionId: collection, coverPath: null, pdfPath: null });
    expect((await api.books.list()).map((book) => book.id)).toEqual(['a1', 'o1']);
    expect(storedProviders(files)).toEqual([BOOKS, 'another-reader']);
  });

  it('stay with the plugin that still registers under the former id, which Atlas holds as Atlas Books', async () => {
    const { api, files, collection } = await atlasWith([recorded('a1', BOOKS)]);
    api.books.setProvider(provider(FORMER));
    expect(bookProvider.get()?.id).toBe(BOOKS);
    await api.books.upsert({ id: 'a2', name: 'Bestiary', collectionId: collection, coverPath: null, pdfPath: null });
    await api.books.remove('a1');
    expect((await api.books.list()).map((book) => [book.id, book.provider])).toEqual([['a2', BOOKS]]);
    expect(storedProviders(files)).toEqual([BOOKS]);
  });
});
