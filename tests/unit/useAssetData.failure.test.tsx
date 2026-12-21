// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { AssetService } from '../../src/app/services/AssetService';
import { AssetThumbnailService } from '../../src/app/services/AssetThumbnailService';
import { useAssetData } from '../../src/app/packages/components/asset-manager/hooks/useAssetData';
import { createInMemoryApp, interceptWrites } from '../mocks/inMemoryVault';
import type { BookProvider } from '../../src/app/api/apiTypes';
import { bookProvider } from '../../src/app/books/bookProvider';
import { BookStore } from '../../src/app/books/BookStore';
import { BOOKS_FILE, serializeBooks } from '../../src/app/books/booksFile';

const ui: { app: App | null } = { app: null };

vi.mock('../../src/app/react/root/AtlasUIContext', () => ({ useAtlasUI: () => ({ app: ui.app, view: null }) }));
vi.mock('../../src/app/react/ViewStoreContext', () => ({ useOptionalAtlasStore: (_selector: unknown, fallback: unknown) => fallback }));

/** A default collection with two tagged tokens; any other collection fails to load. */
async function library(): Promise<AssetService> {
  (AssetService as unknown as { instance: AssetService | null }).instance = null;
  const { app } = createInMemoryApp({ files: { 'atlas-vtt/assets/goblin.png': 'PNG', 'atlas-vtt/assets/wolf.png': 'PNG' } });
  ui.app = app;
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  await assets.addTokenAsset({ name: 'Goblin', imagePath: 'atlas-vtt/assets/goblin.png', tags: ['Forest'], collection: 'default' });
  await assets.addTokenAsset({ name: 'Wolf', imagePath: 'atlas-vtt/assets/wolf.png', tags: [], collection: 'default' });
  await assets.createTag('default', 'tokens', 'Forest');
  vi.spyOn(AssetThumbnailService, 'getInstance').mockReturnValue(new AssetThumbnailService(app, assets, () => new Promise<ArrayBuffer>(() => {})));
  const getAssets = assets.getAssets.bind(assets);
  const getTags = assets.getCollectionTags.bind(assets);
  vi.spyOn(assets, 'getAssets').mockImplementation(async (collection) => {
    if (collection !== 'default') throw new Error('unreadable');
    return getAssets(collection);
  });
  vi.spyOn(assets, 'getCollectionTags').mockImplementation(async (collection, group) => {
    if (collection !== 'default') throw new Error('unreadable');
    return getTags(collection, group);
  });
  return assets;
}

const open = (): ReturnType<typeof renderHook<ReturnType<typeof useAssetData>, { collection: string }>> =>
  renderHook(({ collection }) => useAssetData('tokens', collection, true), { initialProps: { collection: 'default' } });

describe('useAssetData when a collection fails to load', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('reports the failure and holds nothing of the collection shown before', async () => {
    await library();
    const { result, rerender } = open();
    await waitFor(() => expect(result.current.assets.map((asset) => asset.name)).toEqual(['Goblin', 'Wolf']));
    await waitFor(() => expect(result.current.availableTags.map((tag) => tag.name)).toEqual(['Forest']));
    expect(result.current.assetsFailed).toBe(false);

    rerender({ collection: 'gone' });
    await waitFor(() => expect(result.current.assetsFailed).toBe(true));

    expect(result.current.assetsLoading).toBe(false);
    expect(result.current.assets).toEqual([]);
    expect(result.current.assetCounts).toBeNull();
    await waitFor(() => expect(result.current.tagsLoading).toBe(false));
    expect(result.current.availableTags).toEqual([]);
  });

  it('loads again on retry and shows the failure only while it lasts', async () => {
    const assets = await library();
    const { result, rerender } = open();
    rerender({ collection: 'gone' });
    await waitFor(() => expect(result.current.assetsFailed).toBe(true));

    // The collection is readable again, as when its folder came back.
    vi.mocked(assets.getAssets).mockImplementation(async () => []);
    vi.mocked(assets.getCollectionTags).mockImplementation(async () => []);
    act(() => { result.current.retryLoad(); });
    expect(result.current.assetsFailed).toBe(false);
    expect(result.current.assetsLoading).toBe(true);

    await waitFor(() => expect(result.current.assetsLoading).toBe(false));
    expect(result.current.assetsFailed).toBe(false);
    expect(result.current.assetCounts).toEqual({ scenes: 0, maps: 0, encounters: 0, tokens: 0, party: 0, books: 0 });
  });

  it('drops the failure once another collection loads', async () => {
    await library();
    const { result, rerender } = open();
    rerender({ collection: 'gone' });
    await waitFor(() => expect(result.current.assetsFailed).toBe(true));

    rerender({ collection: 'default' });
    expect(result.current.assetsFailed).toBe(false);
    await waitFor(() => expect(result.current.assets.map((asset) => asset.name)).toEqual(['Goblin', 'Wolf']));
    expect(result.current.assetsFailed).toBe(false);
  });
});

/**
 * The library with a book stored and its provider registered, the books file held (`hold.held`) as a sync tool or a
 * virus scanner holds it; `hold.reads` counts the readings of the file.
 */
async function booksHeld(): Promise<{ app: App; hold: { held: boolean; reads: number } }> {
  await library();
  const app = ui.app!;
  await app.vault.adapter.write(BOOKS_FILE, serializeBooks([{
    id: 'a1', type: 'book', name: 'Field Guide', customName: null, collection: 'default', collectionUid: null, tags: [],
    createdAt: 1, modifiedAt: 2, coverPath: null, pdfPath: null, aspect: null, provider: 'reader',
  }]));
  BookStore.release(app);
  const hold = { held: true, reads: 0 };
  interceptWrites(app.vault.adapter, 'read', (path) => {
    if (path !== BOOKS_FILE) return;
    hold.reads++;
    if (hold.held) throw new Error('EBUSY');
  });
  bookProvider.set({ id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null, subscribe: () => () => undefined, forget: vi.fn(), collectionChanged: vi.fn() } as unknown as BookProvider);
  return { app, hold };
}

/** Waits until the books file was read and no reading is under way any more; returns how often it was read. */
async function readingsSettled(hold: { reads: number }): Promise<number> {
  await waitFor(() => expect(hold.reads).toBeGreaterThan(0));
  await act(() => new Promise((resolve) => { window.setTimeout(resolve, 100); }));
  return hold.reads;
}

describe('useAssetData when the books file cannot be read', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    bookProvider.clear();
  });

  it('shows the Books tab failed, not loading for ever, and reads the books again on retry', async () => {
    const { hold } = await booksHeld();
    const { result } = renderHook(() => useAssetData('books', 'default', true));
    await waitFor(() => expect(result.current.assetsFailed).toBe(true));
    expect(result.current.assetsLoading).toBe(false);

    hold.held = false;
    act(() => { result.current.retryLoad(); });
    await waitFor(() => expect(result.current.assets.map((asset) => asset.name)).toEqual(['Field Guide']));
    expect(result.current.assetsFailed).toBe(false);
    expect(result.current.assetsLoading).toBe(false);
  });

  it('reads the books again when the open Books tab is entered after a reading that failed while it was closed', async () => {
    const { hold } = await booksHeld();
    const { result, rerender } = renderHook(({ tab, isOpen }: { tab: 'tokens' | 'books'; isOpen: boolean }) => useAssetData(tab, 'default', isOpen), { initialProps: { tab: 'tokens', isOpen: false } });
    await readingsSettled(hold);

    hold.held = false;
    rerender({ tab: 'books', isOpen: true });
    await waitFor(() => expect(result.current.assets.map((asset) => asset.name)).toEqual(['Field Guide']));
    expect(result.current.assetsFailed).toBe(false);
  });

  it('shows the Books tab loading, not failed, while it reads the books again on entering it after a failure', async () => {
    const { hold } = await booksHeld();
    const { result, rerender } = renderHook(({ tab }: { tab: 'tokens' | 'books' }) => useAssetData(tab, 'default', true), { initialProps: { tab: 'books' } });
    await waitFor(() => expect(result.current.assetsFailed).toBe(true));
    const before = await readingsSettled(hold);

    rerender({ tab: 'tokens' });
    rerender({ tab: 'books' });
    expect(result.current.assetsFailed).toBe(false);
    expect(result.current.assetsLoading).toBe(true);
    await waitFor(() => expect(result.current.assetsFailed).toBe(true));
    expect(hold.reads).toBe(before + 1);
  });

  it('reads a file that always fails once more for each time the Books tab is entered, never in a loop', async () => {
    const { hold } = await booksHeld();
    const { result, rerender } = renderHook(({ tab }: { tab: 'tokens' | 'books' }) => useAssetData(tab, 'default', true), { initialProps: { tab: 'tokens' } });
    const before = await readingsSettled(hold);

    rerender({ tab: 'books' });
    await waitFor(() => expect(result.current.assetsFailed).toBe(true));
    expect(await readingsSettled(hold)).toBe(before + 1);
    await act(() => new Promise((resolve) => { window.setTimeout(resolve, 200); }));
    expect(hold.reads).toBe(before + 1);
  });

  it('reads the books again on retry while the library cannot be opened', async () => {
    const { app, hold } = await booksHeld();
    vi.spyOn(AssetService.getInstance(app), 'initialize').mockRejectedValue(new Error('unreadable'));
    const { result } = renderHook(() => useAssetData('books', 'default', true));
    await waitFor(() => expect(result.current.assetsFailed).toBe(true));
    const before = await readingsSettled(hold);

    hold.held = false;
    act(() => { result.current.retryLoad(); });
    await waitFor(() => expect(BookStore.forApp(app).isLoaded()).toBe(true));
    expect(hold.reads).toBe(before + 1);
    expect(BookStore.forApp(app).getSnapshot().map((book) => book.name)).toEqual(['Field Guide']);
    expect(result.current.assetsFailed).toBe(true);
  });
});
