// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { useAssetData } from '../../src/app/packages/components/asset-manager/hooks/useAssetData';
import { useFollowSelectedCollection } from '../../src/app/packages/components/asset-manager/hooks/useFollowSelectedCollection';
import { useTagsAndCollections } from '../../src/app/packages/components/asset-manager/hooks/useTagsAndCollections';
import type { AssetTagChange } from '../../src/app/packages/components/asset-manager/utils/assetTags';
import { createInMemoryApp, interceptWrites } from '../mocks/inMemoryVault';
import type { BookProvider } from '../../src/app/api/apiTypes';
import { bookProvider } from '../../src/app/books/bookProvider';
import { BOOKS_TEMPORARY_FILE } from '../../src/app/books/booksFile';
import { BookStore } from '../../src/app/books/BookStore';
import { takeBook } from '../../src/app/books/libraryBooks';

const toast = vi.hoisted(() => vi.fn());
vi.mock('../../src/app/react/components/AtlasToast', () => ({ showAtlasToast: toast }));
vi.mock('../../src/app/ui/confirmDialog', () => ({ confirmAction: vi.fn(async () => true) }));

let app: ReturnType<typeof createInMemoryApp>['app'];
let service: AssetService;

beforeEach(async () => {
  (AssetService as unknown as { instance: AssetService | null }).instance = null;
  app = createInMemoryApp({ files: { 'goblin.webp': '', 'wolf.webp': '' } }).app;
  service = AssetService.getInstance(app);
  await service.initialize();
  await service.createCollection('Winter Camp');
  await service.addTokenAsset({ name: 'Goblin', imagePath: 'goblin.webp', collection: 'Default', tags: [] });
  await service.addTokenAsset({ name: 'Wolf', imagePath: 'wolf.webp', collection: 'Winter Camp', tags: [] });
});
afterEach(() => {
  cleanup();
  bookProvider.clear();
  BookStore.release(app);
  toast.mockReset();
});

/** The asset manager's collection wiring: the selection, its data and the Manage dialog's handlers. */
function useManager(initialCollection: string) {
  const [selected, setSelected] = useState(initialCollection);
  const data = useAssetData('tokens', selected, true);
  useFollowSelectedCollection(data.collections, selected, setSelected);
  const manage = useTagsAndCollections(
    app, data.assetService, selected, data.tagsByGroup, data.setAssets,
    data.reloadCollections, data.reloadGlobalTags,
  );
  return { selected, setSelected, data, manage };
}

const mountManager = (initialCollection = 'Default') =>
  renderHook(() => useManager(initialCollection), {
    wrapper: ({ children }) => <AtlasUIContext.Provider value={{ app } as never}>{children}</AtlasUIContext.Provider>,
  });

const shownTokens = (result: { current: ReturnType<typeof useManager> }): string[] =>
  result.current.data.assets.map((asset) => asset.name);

it('renames the default collection with its folder and keeps showing it, also after a reload', async () => {
  const { result, unmount } = mountManager();
  await waitFor(() => expect(shownTokens(result)).toEqual(['Goblin']));

  await act(() => result.current.manage.handleUpdateCollection('Default', '5E'));

  expect(result.current.data.collections.map((c) => [c.id, c.name, c.isDefault])).toContainEqual(['5E', '5E', true]);
  await waitFor(() => expect(result.current.selected).toBe('5E'));
  await waitFor(() => expect(shownTokens(result)).toEqual(['Goblin']));
  expect(app.vault.getFolderByPath('atlas-vtt/collections/5E')).not.toBeNull();
  expect(app.vault.getFolderByPath('atlas-vtt/collections/Default')).toBeNull();

  unmount();
  const reloaded = mountManager('5E');
  await waitFor(() => expect(shownTokens(reloaded.result)).toEqual(['Goblin']));
  expect(reloaded.result.current.data.collections.find((c) => c.id === reloaded.result.current.selected)?.name).toBe('5E');
});

describe('tags of several assets', () => {
  async function mountTwoTokens(): Promise<{ result: { current: ReturnType<typeof useManager> }; changes: AssetTagChange[] }> {
    await service.addTokenAsset({ name: 'Ghoul', imagePath: 'wolf.webp', collection: 'Default', tags: ['Boss'] });
    const { result } = mountManager();
    await waitFor(() => expect(shownTokens(result)).toHaveLength(2));
    const changes = result.current.data.assets.map((asset) => ({ asset, tags: [...(asset.tags ?? []), 'Undead'] }));
    return { result, changes };
  }
  const shownTags = (result: { current: ReturnType<typeof useManager> }): Record<string, string[] | undefined> =>
    Object.fromEntries(result.current.data.assets.map((asset) => [asset.name, asset.tags]));

  it('saves them in one write of the index', async () => {
    const { result, changes } = await mountTwoTokens();
    const saves = vi.spyOn(service as unknown as { saveMetadata(): Promise<void> }, 'saveMetadata');

    await act(() => result.current.manage.setTagsOfAssets(changes));

    expect(saves).toHaveBeenCalledOnce();
    expect(shownTags(result)).toEqual({ Goblin: ['Undead'], Ghoul: ['Boss', 'Undead'] });
    const saved = await service.getAssets('Default', 'token');
    expect(Object.fromEntries(saved.map((asset) => [asset.name, asset.tags]))).toEqual({ Goblin: ['Undead'], Ghoul: ['Boss', 'Undead'] });
  });

  it('shows the tags they held when saving fails', async () => {
    const { result, changes } = await mountTwoTokens();
    vi.spyOn(service, 'updateTagsOfAssets').mockRejectedValueOnce(new Error('disk full'));
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});

    await act(() => result.current.manage.setTagsOfAssets(changes));

    expect(shownTags(result)).toEqual({ Goblin: [], Ghoul: ['Boss'] });
  });
});

it('shows a renamed non-default collection and deletes it by id', async () => {
  const { result } = mountManager('Winter Camp');
  await waitFor(() => expect(shownTokens(result)).toEqual(['Wolf']));

  // Another collection's name is refused, also in other letter case.
  await act(() => result.current.manage.handleUpdateCollection('Winter Camp', 'default'));
  expect(result.current.data.collections.map((c) => c.name)).toEqual(['Default', 'Winter Camp']);

  await act(() => result.current.manage.handleUpdateCollection('Winter Camp', 'Frozen Keep'));
  await waitFor(() => expect(result.current.selected).toBe('Frozen Keep'));
  await waitFor(() => expect(shownTokens(result)).toEqual(['Wolf']));

  await act(() => result.current.manage.handleDeleteCollections([{ id: 'Frozen Keep', name: 'Frozen Keep' }]));
  await waitFor(() => expect(result.current.selected).toBe('Default'));
  await waitFor(() => expect(shownTokens(result)).toEqual(['Goblin']));
  expect(result.current.data.collections.map((c) => c.id)).toEqual(['Default']);
});

it('reads the index from disk when it opens, not on every collection switch', async () => {
  const { result } = mountManager();
  await waitFor(() => expect(shownTokens(result)).toEqual(['Goblin']));
  const reads = vi.mocked(app.vault.adapter.read).mock.calls.length;

  await act(async () => { result.current.setSelected('Winter Camp'); });
  await waitFor(() => expect(shownTokens(result)).toEqual(['Wolf']));

  expect(vi.mocked(app.vault.adapter.read).mock.calls.length).toBe(reads);
});

it('shows the newly selected collection when a refresh was announced before the switch rendered', async () => {
  const handlers = new Set<() => unknown>();
  app.workspace.on = ((_name: string, callback: () => unknown) => { handlers.add(callback); return callback; }) as never;
  app.workspace.offref = ((ref: () => unknown) => { handlers.delete(ref); }) as never;
  const { result } = mountManager();
  await waitFor(() => expect(shownTokens(result)).toEqual(['Goblin']));

  // Reading the index from disk takes a moment in Obsidian.
  const read = app.vault.adapter.read;
  app.vault.adapter.read = vi.fn(async (path: string): Promise<string> => {
    await new Promise((resolve) => window.setTimeout(resolve, 10));
    return read(path);
  });

  // An import selects its collection and announces the change before React re-renders.
  await act(async () => {
    result.current.setSelected('Winter Camp');
    handlers.forEach((handler) => { void handler(); });
  });
  await act(() => new Promise((resolve) => window.setTimeout(resolve, 50)));

  expect(shownTokens(result)).toEqual(['Wolf']);
});

it('reads nothing of books when deleting a collection without a book provider', async () => {
  const { result } = mountManager();
  await waitFor(() => expect(shownTokens(result)).toEqual(['Goblin']));
  await act(() => result.current.manage.handleDeleteCollections([{ id: 'Winter Camp', name: 'Winter Camp' }]));

  expect((await service.getCollections()).map((c) => c.id)).toEqual(['Default']);
  const adapter = vi.mocked(app.vault.adapter);
  expect([...adapter.exists.mock.calls, ...adapter.read.mock.calls].map(([path]) => path).filter((path) => path.includes('books.json'))).toEqual([]);
});

describe('the books of deleted collections', () => {
  const reader = { id: 'reader', forget: vi.fn(async () => undefined), collectionChanged: vi.fn(), status: () => null, subscribe: () => () => undefined } as unknown as BookProvider;
  const book = { name: 'Guide', coverPath: null, pdfPath: null, workedAt: null };
  const both = [{ id: 'Winter Camp', name: 'Winter Camp' }, { id: 'Frozen Keep', name: 'Frozen Keep' }];

  beforeEach(async () => {
    bookProvider.set(reader);
    await service.createCollection('Frozen Keep');
    await takeBook(app, reader, { ...book, id: 'a1', collectionId: 'Winter Camp' }, () => true);
    await takeBook(app, reader, { ...book, id: 'b2', collectionId: 'Frozen Keep' }, () => true);
  });

  it('are forgotten, also when the collections reloaded first and placed them in the default collection', async () => {
    const { result } = mountManager();
    await waitFor(() => expect(shownTokens(result)).toEqual(['Goblin']));

    await act(() => result.current.manage.handleDeleteCollections(both));

    expect(BookStore.forApp(app).getSnapshot()).toEqual([]);
    expect(vi.mocked(reader.forget).mock.calls).toEqual([['a1'], ['b2']]);
  });

  it('failing to go, leave the collections deleted without saying the delete failed', async () => {
    interceptWrites(app.vault.adapter, 'write', (path) => {
      if (path === BOOKS_TEMPORARY_FILE) throw new Error('disk full');
    });
    const { result } = mountManager();
    await waitFor(() => expect(shownTokens(result)).toEqual(['Goblin']));

    await act(() => result.current.manage.handleDeleteCollections(both));

    expect(toast).not.toHaveBeenCalled();
    expect((await service.getCollections()).map((c) => c.id)).toEqual(['Default']);
  });
});
