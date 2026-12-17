// @vitest-environment jsdom
import React from 'react';
import type { App } from 'obsidian';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookProvider } from '../../../src/app/api/apiTypes';
import type { BookInput } from '../../../src/app/books/bookTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { BookStore } from '../../../src/app/books/BookStore';
import { deleteCollectionsWithBooks, followCollections, renameBookTo, setTagsOfBooks, takeBook } from '../../../src/app/books/libraryBooks';
import { BOOKS_FILE, BOOKS_TEMPORARY_FILE } from '../../../src/app/books/booksFile';
import { TabSwitcher } from '../../../src/app/packages/components/asset-manager/components/TabSwitcher';
import { useBooksTab } from '../../../src/app/packages/components/asset-manager/hooks/useBooksTab';
import { useTagsAndCollections } from '../../../src/app/packages/components/asset-manager/hooks/useTagsAndCollections';
import { forgetBookCards, moveBookCards } from '../../../src/app/packages/components/asset-manager/utils/bookActions';
import { bookCard } from '../../../src/app/packages/components/asset-manager/utils/bookCards';
import type { AnyAsset, Tab } from '../../../src/app/packages/components/asset-manager/types';
import type { TagsByGroup } from '../../../src/app/packages/components/asset-manager/utils/assetTags';
import { AssetService } from '../../../src/app/services/AssetService';
import { runInBackground } from '../../../src/app/utils/backgroundTask';
import { createInMemoryApp, interceptWrites } from '../../mocks/inMemoryVault';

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
  await takeBook(vault.app, provider, { id: 'a1', name: 'Field Guide', collectionId: 'Monsters', coverPath: null, pdfPath: PDF, workedAt: null }, () => true);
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
    const giveWay = vi.fn();
    const provider = reader();
    const remove = bookProvider.set(provider);
    const { result, rerender } = renderHook(({ tab }: { tab: Tab }) => useBooksTab(tab, changeTab, giveWay, 'Monsters'), { initialProps: { tab: 'books' } });
    act(() => result.current?.());
    expect(changeTab).toHaveBeenCalledWith('books');
    expect(provider.add).toHaveBeenCalledWith('Monsters');
    act(() => remove());
    rerender({ tab: 'books' });
    expect(result.current).toBeNull();
    expect(giveWay).toHaveBeenLastCalledWith('tokens');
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
    await takeBook(app, provider, { id: 'b2', name: 'Atlas of Lost Roads', collectionId: 'Monsters', coverPath: null, pdfPath: null, workedAt: null }, () => true);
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
    expect(provider.collectionChanged).toHaveBeenCalledWith('a1', defaultId, 'user');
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
});

/**
 * As Atlas runs it: the manager reloads its collections once the delete is through, and the books follow their
 * collections then, in the background (`useBookCards`), where a failure is logged; another manager open over a map
 * may do the same while the index is saved.
 */
describe('deleting a collection that holds books', () => {
  async function deleteMonsters(app: App, assets: AssetService): Promise<boolean> {
    let following: Promise<void> = Promise.resolve();
    const reloadCollections = async (): Promise<void> => {
      following = followCollections(app);
      runInBackground(following, 'Placing books in their collections');
    };
    const { result } = renderHook(() => useTagsAndCollections(app, assets, 'Monsters', { tokens: [], maps: [], books: [] }, vi.fn(), reloadCollections, async () => undefined));
    let deleted: Promise<boolean> = Promise.resolve(false);
    act(() => { deleted = result.current.handleDeleteCollections([{ id: 'Monsters', name: 'Monsters' }]); });
    await confirm('Delete');
    const settled = await act(() => settles(deleted));
    await Promise.allSettled([following]);
    return settled;
  }
  const collectionIds = async (assets: AssetService): Promise<string[]> => (await assets.getCollections()).map((collection) => collection.id);

  it('takes its books out of the library and has their provider forget them, trashing nothing of the books', async () => {
    const { app, assets, files, provider } = await library();
    expect(await deleteMonsters(app, assets)).toBe(true);
    expect(BookStore.forApp(app).get('a1')).toBeUndefined();
    expect(provider.forget).toHaveBeenCalledWith('a1');
    expect(files.get(PDF)).toBe('PDF');
  });

  it('is not held up by a provider that never answers a forget', async () => {
    const { app, assets, provider } = await library();
    provider.forget.mockImplementation(() => new Promise(() => undefined));
    expect(await deleteMonsters(app, assets)).toBe(true);
    expect(provider.forget).toHaveBeenCalledWith('a1');
    expect(await collectionIds(assets)).not.toContain('Monsters');
  });

  it('takes the books out before anything places them in the default collection, so their provider only hears they are forgotten', async () => {
    const { app, assets, provider } = await library();
    interceptWrites(app.vault.adapter, 'write', (path) => {
      if (path.endsWith('assets-metadata.json')) void followCollections(app);
    });
    expect(await deleteMonsters(app, assets)).toBe(true);
    await BookStore.forApp(app).idle();
    expect(provider.collectionChanged).not.toHaveBeenCalled();
    expect(provider.forget.mock.calls).toEqual([['a1']]);
    expect(BookStore.forApp(app).getSnapshot()).toEqual([]);
  });

  it('deletes the collection while the books file cannot be reached', async () => {
    const { app, assets, provider } = await library();
    BookStore.release(app);
    for (const call of ['read', 'write']) {
      interceptWrites(app.vault.adapter, call, (path) => {
        if (path === BOOKS_FILE || path === BOOKS_TEMPORARY_FILE) throw new Error('EBUSY');
      });
    }
    expect(await deleteMonsters(app, assets)).toBe(true);
    expect(await collectionIds(assets)).not.toContain('Monsters');
    expect(document.querySelector('.atlas-toast')).toBeNull();
    expect(provider.forget).not.toHaveBeenCalled();
  });

  it('keeps the books, with the user\'s names and tags, where the collection could not be deleted', async () => {
    const { app, assets, provider } = await library();
    await renameBookTo(app, 'a1', 'My Guide');
    await setTagsOfBooks(app, [{ id: 'a1', tags: ['Bestiary'] }]);
    interceptWrites(app.vault.adapter, 'write', (path) => {
      if (path.endsWith('assets-metadata.json')) throw new Error('disk full');
    });
    expect(await deleteMonsters(app, assets)).toBe(true);
    expect(await collectionIds(assets)).toContain('Monsters');
    expect(BookStore.forApp(app).get('a1')).toMatchObject({ collection: 'Monsters', customName: 'My Guide', tags: ['Bestiary'] });
    expect(provider.forget).not.toHaveBeenCalled();
    expect(provider.collectionChanged).not.toHaveBeenCalled();
  });

  /** The provider hands the book in again, as its sync does at any time. */
  const handIn = (app: App, provider: BookProvider): Promise<void> =>
    takeBook(app, provider, { id: 'a1', name: 'Field Guide', collectionId: 'Monsters', coverPath: null, pdfPath: PDF, workedAt: null }, () => true);

  it('gives the user\'s name and tags back to the book its provider handed in again while the delete failed', async () => {
    const { app, provider } = await library();
    await renameBookTo(app, 'a1', 'My Guide');
    await setTagsOfBooks(app, [{ id: 'a1', tags: ['Bestiary'] }]);
    await expect(deleteCollectionsWithBooks(app, ['Monsters'], async () => {
      await handIn(app, provider);
      throw new Error('disk full');
    })).rejects.toThrow('disk full');
    expect(BookStore.forApp(app).get('a1')).toMatchObject({ collection: 'Monsters', customName: 'My Guide', tags: ['Bestiary'] });
    expect(provider.forget).not.toHaveBeenCalled();
  });

  it.each(['before', 'after'])('takes out the book its provider handed in again %s the collection went, and has the provider forget it', async (when) => {
    const { app, assets, provider } = await library();
    await deleteCollectionsWithBooks(app, ['Monsters'], async () => {
      if (when === 'before') await handIn(app, provider);
      await assets.deleteCollection('Monsters');
      if (when === 'after') await handIn(app, provider);
    });
    expect(BookStore.forApp(app).get('a1')).toBeUndefined();
    expect(provider.forget.mock.calls).toEqual([['a1']]);
  });

  it('has the provider forget no book it handed in again that the library could not take out', async () => {
    const { app, assets, provider } = await library();
    await deleteCollectionsWithBooks(app, ['Monsters'], async () => {
      await handIn(app, provider);
      await assets.deleteCollection('Monsters');
      interceptWrites(app.vault.adapter, 'write', (path) => { if (path === BOOKS_TEMPORARY_FILE) throw new Error('EBUSY'); });
    });
    expect(BookStore.forApp(app).get('a1')).toBeDefined();
    expect(provider.forget).not.toHaveBeenCalled();
  });
});

describe('the confirmation of deleting collections', () => {
  /** The paragraphs of the confirmation that deleting `collections` shows; it is cancelled. */
  async function paragraphs(app: App, assets: AssetService, collections: readonly string[]): Promise<string[]> {
    const { result } = renderHook(() => useTagsAndCollections(app, assets, 'Monsters', { tokens: [], maps: [], books: [] }, vi.fn(), async () => undefined, async () => undefined));
    let deleted: Promise<boolean> = Promise.resolve(true);
    act(() => { deleted = result.current.handleDeleteCollections(collections.map((id) => ({ id, name: id }))); });
    await waitFor(() => screen.getByRole('button', { name: 'Cancel' }));
    const shown = [...document.querySelectorAll('.atlas-text-dialog__message')].map((paragraph) => paragraph.textContent);
    await confirm('Cancel');
    expect(await act(() => deleted)).toBe(false);
    return shown as string[];
  }

  it('says that the book in the collection is forgotten with what was read from it, and that its PDF stays', async () => {
    const { app, assets } = await library();
    expect(await paragraphs(app, assets, ['Monsters'])).toEqual([
      'Every scene, map, token and encounter in it moves to the trash.',
      '1 book is forgotten, with what was read from it. Its PDF stays in the vault.',
    ]);
    expect(BookStore.forApp(app).get('a1')).toBeDefined();
  });

  it('counts the books of every collection deleted at once, and none of a collection that stays', async () => {
    const { app, assets, provider } = await library();
    await assets.createCollection('Beasts');
    const book = (id: string, collectionId: string): BookInput => ({ id, name: id, collectionId, coverPath: null, pdfPath: PDF, workedAt: null });
    for (const [id, collection] of [['a2', 'Monsters'], ['a3', 'Beasts'], ['a4', assets.getDefaultCollectionId()]] as const) {
      await takeBook(app, provider, book(id, collection), () => true);
    }
    expect(await paragraphs(app, assets, ['Monsters', 'Beasts'])).toEqual([
      'Every scene, map, token and encounter in them moves to the trash.',
      '3 books are forgotten, with what was read from them. Their PDFs stay in the vault.',
    ]);
  });

  it('says nothing of books where the collection holds none', async () => {
    const { app, assets } = await library();
    await assets.createCollection('Empty');
    expect(await paragraphs(app, assets, ['Empty'])).toEqual(['Every scene, map, token and encounter in it moves to the trash.']);
  });

  it('says nothing of books while no provider is registered, which leaves them in the library', async () => {
    const { app, assets } = await library();
    bookProvider.clear();
    expect(await paragraphs(app, assets, ['Monsters'])).toEqual(['Every scene, map, token and encounter in it moves to the trash.']);
  });
});
