// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookProvider, BookStatus, PendingBook } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { takeBook } from '../../../src/app/books/libraryBooks';
import { AddingBookCard } from '../../../src/app/packages/components/asset-manager/components/AddingBookCard';
import { AssetCard } from '../../../src/app/packages/components/asset-manager/components/AssetCard';
import { useBookCards } from '../../../src/app/packages/components/asset-manager/hooks/useBookCards';
import { useSelectionHandlers, type VisibleIds } from '../../../src/app/packages/components/asset-manager/hooks/useSelectionHandlers';
import type { AssetCardHandlers } from '../../../src/app/packages/components/asset-manager/hooks/useAssetCardHandlers';
import type { AnyAsset, BookAsset, CollectionOption } from '../../../src/app/packages/components/asset-manager/types';
import { sortAssets } from '../../../src/app/packages/components/asset-manager/utils/assetSort';
import { addingCardId } from '../../../src/app/packages/components/asset-manager/utils/bookCards';
import { TooltipProvider } from '../../../src/app/packages/components/primitives/tooltip';
import { AssetService } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const LETTER = { width: 8.5, height: 11 };

const book = (fields: Partial<BookAsset> = {}): BookAsset => ({
  id: 'a1', name: 'Field Guide', type: 'books', thumbnailUrl: 'app://covers/a1.png', tags: [], folderId: null, modifiedAt: 0,
  status: { line: 'Unread', progress: null }, cover: LETTER, shelf: LETTER.height / LETTER.width, ...fields,
});

const handlers = (): AssetCardHandlers => ({
  onSelect: vi.fn(), onContextMenu: vi.fn(), onOpen: vi.fn(), onDelete: vi.fn(), onDragStart: vi.fn(), onDragEnd: vi.fn(),
  onSpawnCountChange: vi.fn(), onOpenStatblock: vi.fn(), onArtNeeded: vi.fn(),
});

/** A provider whose adds and statuses the test sets, and whose listeners it tells. */
function adder(): BookProvider & { setAdds: (adds: PendingBook[]) => void; statuses: Map<string, BookStatus> } {
  const listeners = new Set<() => void>();
  let adds: PendingBook[] = [];
  const statuses = new Map<string, BookStatus>();
  return {
    id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: (id) => statuses.get(id) ?? null,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
    pending: () => adds,
    statuses,
    setAdds: (next) => { adds = next; for (const listener of listeners) listener(); },
  };
}

async function library() {
  AssetService.resetInstance();
  const vault = createInMemoryApp({ files: { 'Books/Field Guide.pdf': 'PDF' } });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  const monsters = await assets.createCollection('Monsters');
  const provider = adder();
  bookProvider.set(provider);
  const collections: CollectionOption[] = [{ id: monsters.id, uid: monsters.uid, name: 'Monsters' }];
  const hand = (id: string, name: string, workedAt: number): Promise<void> => takeBook(vault.app, provider, { id, name, collectionId: monsters.id, coverPath: null, pdfPath: null, workedAt }, () => true);
  return { ...vault, provider, collection: monsters.id, collections, hand };
}

const add = (key: string, collectionId: string, fields: Partial<PendingBook> = {}): PendingBook => ({ key, name: key, collectionId, progress: null, bookId: null, ...fields });
const names = (cards: readonly AnyAsset[]): string[] => cards.map((card) => card.name);

beforeEach(() => bookProvider.clear());
afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('a book being added', () => {
  it('stands in its collection from the moment its provider lists it, and in no other', async () => {
    const { app, provider, collection, collections } = await library();
    const { result } = renderHook(() => useBookCards(app, collection, collections, true));
    expect(result.current.cards).toEqual([]);
    act(() => provider.setAdds([add('Bestiary', collection, { progress: 0.4 }), add('Atlas of Elsewhere', 'Default')]));
    expect(result.current.cards).toMatchObject([{ id: addingCardId('Bestiary'), name: 'Bestiary', adding: { progress: 0.4 }, thumbnailUrl: '' }]);
    act(() => provider.setAdds([]));
    expect(result.current.cards).toEqual([]);
  });

  it('hides the book it names until it is no longer listed, and the book then keeps its cell', async () => {
    const { app, provider, collection, collections, hand } = await library();
    const { result } = renderHook(() => useBookCards(app, collection, collections, true));
    act(() => provider.setAdds([add('k1', collection, { name: 'Field Guide', progress: 0.6, bookId: 'b1' })]));
    await act(() => hand('b1', 'Field Guide', 10));
    expect(result.current.cards.map((card) => card.id)).toEqual([addingCardId('k1')]);
    act(() => provider.setAdds([]));
    expect(result.current.cards).toMatchObject([{ id: 'b1', cellKey: addingCardId('k1') }]);
    expect(result.current.cards[0]).not.toHaveProperty('adding');
  });

  it('is followed by the book where it stood, in either order by date', async () => {
    const { app, provider, collection, collections, hand } = await library();
    await act(() => hand('b0', 'Old Tome', 1));
    const { result } = renderHook(() => useBookCards(app, collection, collections, true));
    // Named against the order they are added in, so a sort by name alone would stand them otherwise.
    const queued = [add('k1', collection, { name: 'Tome C', bookId: 'c' }), add('k2', collection, { name: 'Tome A', bookId: 'a' }), add('k3', collection, { name: 'Tome B', bookId: 'b' })];
    act(() => provider.setAdds(queued));
    const before = { desc: names(sortAssets(result.current.cards, 'date', 'desc')), asc: names(sortAssets(result.current.cards, 'date', 'asc')) };
    expect(before).toEqual({ desc: ['Tome B', 'Tome A', 'Tome C', 'Old Tome'], asc: ['Old Tome', 'Tome C', 'Tome A', 'Tome B'] });
    await act(() => hand('c', 'Tome C', Date.now()));
    act(() => provider.setAdds(queued.slice(1)));
    expect(names(sortAssets(result.current.cards, 'date', 'desc'))).toEqual(['Tome B', 'Tome A', 'Tome C', 'Old Tome']);
    expect(names(sortAssets(result.current.cards, 'date', 'asc'))).toEqual(['Old Tome', 'Tome C', 'Tome A', 'Tome B']);
  });

  it('shows its name where the cover will be, how far it has come where its provider says, and that it is being added', () => {
    render(<AddingBookCard asset={{ ...book({ id: addingCardId('k1'), name: 'Bestiary', thumbnailUrl: '', status: null }), adding: { progress: 0.4 } }} tabbable position={1} setSize={1} />);
    const card = screen.getByRole('option', { name: 'Bestiary', description: 'Adding' });
    expect(card.getAttribute('aria-disabled')).toBe('true');
    expect(card.querySelector('.atlas-asset-book-placeholder')?.textContent).toBe('Bestiary');
    expect(card.querySelector('.atlas-skeleton[data-live]')).not.toBeNull();
    expect(card.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('40');
    cleanup();
    render(<AddingBookCard asset={{ ...book({ id: addingCardId('k2'), name: 'Bestiary', thumbnailUrl: '', status: null }), adding: { progress: null } }} tabbable={false} position={1} setSize={1} />);
    expect(screen.getByRole('option').querySelector('[role="progressbar"]')).toBeNull();
  });

  it('takes no press: no checkbox, tags or menu button, and no selection', () => {
    render(<AddingBookCard asset={{ ...book({ id: addingCardId('k1'), thumbnailUrl: '', status: null }), adding: { progress: 0 } }} tabbable position={1} setSize={1} />);
    const card = screen.getByRole('option');
    expect(card.querySelector('.atlas-asset-card-checkbox, .atlas-asset-card-tags')).toBeNull();
    expect(card.nextElementSibling).toBeNull();
    expect(card.getAttribute('draggable')).toBeNull();
    const visible = { current: { assets: ['a1'], folders: [] } as VisibleIds };
    const { result } = renderHook(() => useSelectionHandlers(visible, [], 'books', true, { current: null }));
    act(() => result.current.handleAssetSelect(addingCardId('k1')));
    act(() => result.current.handleAssetSelect(addingCardId('k1'), new MouseEvent('click', { shiftKey: true })));
    expect(result.current.selectedAssetIds).toEqual([]);
    act(() => result.current.handleAssetSelect('a1'));
    expect(result.current.selectedAssetIds).toEqual(['a1']);
  });
});

describe('a book not opened since it was added', () => {
  function renderCard(asset: BookAsset): HTMLElement {
    render(<TooltipProvider><AssetCard asset={asset} isSelected={false} isDragging={false} spawnCount={1} {...handlers()} /></TooltipProvider>);
    return screen.getByRole('option');
  }

  it('carries a quiet word on its cover, said in its description beside its provider\'s line', () => {
    const card = renderCard(book({ status: { line: 'Unread', progress: null, unopened: true } }));
    expect(card.querySelector('.atlas-asset-card-thumb .atlas-asset-book-new')?.getAttribute('data-label')).toBe('New');
    expect(screen.getByRole('option', { name: 'Field Guide', description: 'New · Unread' })).toBe(card);
  });

  it('carries none once opened', () => {
    const card = renderCard(book());
    expect(card.querySelector('.atlas-asset-book-new')).toBeNull();
    expect(screen.getByRole('option', { name: 'Field Guide', description: 'Unread' })).toBe(card);
  });
});
