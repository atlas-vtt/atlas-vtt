// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookProvider } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { BookStore } from '../../../src/app/books/BookStore';
import { setTagsOfBooks, takeBook } from '../../../src/app/books/libraryBooks';
import { TabSwitcher } from '../../../src/app/packages/components/asset-manager/components/TabSwitcher';
import { useBooksTab } from '../../../src/app/packages/components/asset-manager/hooks/useBooksTab';
import { useTagsAndCollections } from '../../../src/app/packages/components/asset-manager/hooks/useTagsAndCollections';
import { forgetBookCards, moveBookCards } from '../../../src/app/packages/components/asset-manager/utils/bookActions';
import { bookCard } from '../../../src/app/packages/components/asset-manager/utils/bookCards';
import type { AnyAsset, Tab } from '../../../src/app/packages/components/asset-manager/types';
import type { TagsByGroup } from '../../../src/app/packages/components/asset-manager/utils/assetTags';
import { AssetService } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const PDF = 'Books/Field Guide.pdf';

function reader(): BookProvider & Record<'add' | 'forget' | 'collectionChanged', ReturnType<typeof vi.fn>> {
  return {
    id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null,
    subscribe: () => () => undefined, forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
  } as never;
}

async function library() {
  AssetService.resetInstance();
  const vault = createInMemoryApp({ files: { [PDF]: 'PDF' } });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.createCollection('Monsters');
  const provider = reader();
  bookProvider.set(provider);
  await takeBook(vault.app, provider, { id: 'a1', name: 'Field Guide', collectionId: 'Monsters', coverPath: null, pdfPath: PDF, workedAt: null });
  const card = (): AnyAsset => bookCard(vault.app, BookStore.forApp(vault.app).get('a1')!, null);
  return { ...vault, assets, provider, card };
}

/** Whether `work` settled within a moment: a call that waits on a provider that never answers does not. */
async function settles(work: Promise<unknown>): Promise<boolean> {
  return Promise.race([work.then(() => true), new Promise<boolean>((resolve) => { window.setTimeout(() => resolve(false), 200); })]);
}

/** Presses the button of the confirmation dialog Atlas shows over everything. */
async function confirm(label: string): Promise<void> {
  const button = await waitFor(() => screen.getByRole('button', { name: label }));
  act(() => button.click());
}

beforeEach(() => bookProvider.clear());
afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('the Books tab', () => {
  it('is in the tab strip only while a book provider is registered', () => {
    render(<TabSwitcher activeTab="tokens" onTabChange={() => undefined} assetCounts={null} />);
    expect(screen.queryByRole('button', { name: /^Books/ })).toBeNull();
    let remove = (): void => undefined;
    act(() => { remove = bookProvider.set(reader()); });
    expect(screen.getByRole('button', { name: /^Books/ })).toBeTruthy();
    act(() => remove());
    expect(screen.queryByRole('button', { name: /^Books/ })).toBeNull();
  });

  it('gives way to Tokens when the provider goes, and starts an import there only with a provider', () => {
    const changeTab = vi.fn();
    const provider = reader();
    const remove = bookProvider.set(provider);
    const { result, rerender } = renderHook(({ tab }: { tab: Tab }) => useBooksTab(tab, changeTab, 'Monsters'), { initialProps: { tab: 'books' } });
    act(() => result.current?.());
    expect(changeTab).toHaveBeenCalledWith('books');
    expect(provider.add).toHaveBeenCalledWith('Monsters');
    act(() => remove());
    rerender({ tab: 'books' });
    expect(result.current).toBeNull();
    expect(changeTab).toHaveBeenLastCalledWith('tokens');
  });
});

describe('what the user does with a book', () => {
  it('forgets it only once confirmed: it leaves the library and its provider forgets it, its PDF stays', async () => {
    const { app, files, provider, card } = await library();
    const setSelected = vi.fn();
    const cancelled = forgetBookCards(app, [card()], setSelected);
    act(() => screen.getByRole('button', { name: 'Cancel' }).click());
    await cancelled;
    expect(provider.forget).not.toHaveBeenCalled();

    const forgetting = forgetBookCards(app, [card()], setSelected);
    expect(screen.getByText('Its notes and tokens stay.')).toBeTruthy();
    await confirm('Forget book');
    await forgetting;
    expect(provider.forget).toHaveBeenCalledWith('a1');
    expect(BookStore.forApp(app).get('a1')).toBeUndefined();
    expect(files.get(PDF)).toBe('PDF');
  });

  it('forgets every book chosen and lets go of them, while their provider never answers a forget', async () => {
    const { app, provider, card } = await library();
    provider.forget.mockImplementation(() => new Promise(() => undefined));
    await takeBook(app, provider, { id: 'b2', name: 'Atlas of Lost Roads', collectionId: 'Monsters', coverPath: null, pdfPath: null, workedAt: null });
    const second = bookCard(app, BookStore.forApp(app).get('b2')!, null);
    const setSelected = vi.fn();
    const forgetting = forgetBookCards(app, [card(), second], setSelected);
    await confirm('Forget 2 books');
    expect(await settles(forgetting)).toBe(true);
    expect(provider.forget.mock.calls).toEqual([['a1'], ['b2']]);
    expect(setSelected).toHaveBeenCalled();
    expect(BookStore.forApp(app).getSnapshot()).toEqual([]);
  });

  it('moves it to another collection and tells its provider', async () => {
    const { app, provider, card } = await library();
    const defaultId = AssetService.getInstance(app).getDefaultCollectionId();
    await moveBookCards({ app, assetService: null, setAssets: vi.fn(), setSelectedAssetIds: vi.fn() }, [card()], { id: defaultId, uid: 'u', name: defaultId });
    expect(BookStore.forApp(app).get('a1')?.collection).toBe(defaultId);
    expect(provider.collectionChanged).toHaveBeenCalledWith('a1', defaultId);
  });

  it('keeps its tags apart from token tags: renaming or deleting a book tag retags the books, a token tag of that name leaves them', async () => {
    const { app, assets } = await library();
    await assets.createTag('Monsters', 'tokens', 'Bestiary');
    await assets.createTag('Monsters', 'books', 'Bestiary');
    await setTagsOfBooks(app, [{ id: 'a1', tags: ['Bestiary'] }]);
    const tagsByGroup = async (): Promise<TagsByGroup> => ({
      tokens: await assets.getCollectionTags('Monsters', 'tokens'), maps: [], books: await assets.getCollectionTags('Monsters', 'books'),
    });
    const { result, rerender } = renderHook(({ tags }: { tags: TagsByGroup }) => useTagsAndCollections(app, assets, 'Monsters', tags, vi.fn(), async () => undefined, async () => undefined), { initialProps: { tags: await tagsByGroup() } });
    const bookTags = (): readonly string[] | undefined => BookStore.forApp(app).get('a1')?.tags;

    await act(() => result.current.handleUpdateTag('tokens', 'bestiary', 'Beasts'));
    expect(bookTags()).toEqual(['Bestiary']);
    await act(() => result.current.handleUpdateTag('books', 'bestiary', 'Monster Manual'));
    expect(bookTags()).toEqual(['Monster Manual']);
    expect((await assets.getCollectionTags('Monsters', 'books')).map((tag) => tag.name)).toEqual(['Monster Manual']);
    expect((await assets.getCollectionTags('Monsters', 'tokens')).map((tag) => tag.name)).toEqual(['Beasts']);

    rerender({ tags: await tagsByGroup() });
    await act(() => result.current.handleDeleteTag('books', 'monster-manual'));
    expect(bookTags()).toEqual([]);
  });

  it('goes with its collection when the collection is deleted, which trashes nothing of the book', async () => {
    const { app, assets, files, provider } = await library();
    const { result } = renderHook(() => useTagsAndCollections(app, assets, 'Monsters', { tokens: [], maps: [], books: [] }, vi.fn(), async () => undefined, async () => undefined));
    let deleted: Promise<boolean> = Promise.resolve(false);
    act(() => { deleted = result.current.handleDeleteCollections([{ id: 'Monsters', name: 'Monsters' }]); });
    await confirm('Delete');
    await act(() => deleted);
    expect(BookStore.forApp(app).get('a1')).toBeUndefined();
    expect(provider.forget).toHaveBeenCalledWith('a1');
    expect(files.get(PDF)).toBe('PDF');
  });

  it('deletes the collection without waiting on a provider that never answers a forget', async () => {
    const { app, assets, provider } = await library();
    provider.forget.mockImplementation(() => new Promise(() => undefined));
    const { result } = renderHook(() => useTagsAndCollections(app, assets, 'Monsters', { tokens: [], maps: [], books: [] }, vi.fn(), async () => undefined, async () => undefined));
    let deleted: Promise<boolean> = Promise.resolve(false);
    act(() => { deleted = result.current.handleDeleteCollections([{ id: 'Monsters', name: 'Monsters' }]); });
    await confirm('Delete');
    expect(await settles(deleted)).toBe(true);
    expect(provider.forget).toHaveBeenCalledWith('a1');
    expect((await assets.getCollections()).map((collection) => collection.id)).not.toContain('Monsters');
  });
});
