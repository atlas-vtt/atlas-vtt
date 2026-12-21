// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookProvider, PendingBook } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { takeBook } from '../../../src/app/books/libraryBooks';
import { AddingBookCard } from '../../../src/app/packages/components/asset-manager/components/AddingBookCard';
import { AssetCard } from '../../../src/app/packages/components/asset-manager/components/AssetCard';
import { GridCells } from '../../../src/app/packages/components/asset-manager/components/GridCells';
import { useBookCards } from '../../../src/app/packages/components/asset-manager/hooks/useBookCards';
import type { AssetCardHandlers } from '../../../src/app/packages/components/asset-manager/hooks/useAssetCardHandlers';
import type { BookAsset, CollectionOption } from '../../../src/app/packages/components/asset-manager/types';
import { addingCardId } from '../../../src/app/packages/components/asset-manager/utils/bookCards';
import { coverShape, DEFAULT_COVER } from '../../../src/app/packages/components/asset-manager/utils/coverFormats';
import { TooltipProvider } from '../../../src/app/packages/components/primitives/tooltip';
import { AssetService } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const A5 = coverShape(1, Math.SQRT2);

/** A provider whose adds the test sets, and whose listeners it tells. */
function adder(): BookProvider & { setAdds: (adds: PendingBook[]) => void } {
  const listeners = new Set<() => void>();
  let adds: PendingBook[] = [];
  return {
    id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
    pending: () => adds,
    setAdds: (next) => { adds = next; for (const listener of listeners) listener(); },
  };
}

async function library() {
  AssetService.resetInstance();
  const vault = createInMemoryApp();
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  const monsters = await assets.createCollection('Monsters');
  const provider = adder();
  bookProvider.set(provider);
  const collections: CollectionOption[] = [{ id: monsters.id, uid: monsters.uid, name: 'Monsters' }];
  const hand = (id: string, aspect?: number): Promise<void> => takeBook(vault.app, provider, {
    id, name: id, collectionId: monsters.id, coverPath: `covers/${id}.png`, pdfPath: null, workedAt: null, ...(aspect !== undefined && { aspect }),
  }, () => true);
  const cards = renderHook(() => useBookCards(vault.app, monsters.id, collections, true));
  return { provider, collection: monsters.id, hand, cards };
}

const add = (key: string, collectionId: string, fields: Partial<PendingBook> = {}): PendingBook => ({ key, name: key, collectionId, progress: 0, bookId: null, ...fields });

/** Pictures read for their shape: none loads unless the test says so. */
const asked: string[] = [];
class Picture {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(url: string) { asked.push(url); }
}

beforeEach(() => {
  bookProvider.clear();
  asked.length = 0;
  vi.stubGlobal('Image', Picture);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

describe('the shape of a book being added and of the book that follows it', () => {
  it('an add takes the shape its provider gives as soon as it gives it, and the cells grow to it', async () => {
    const { provider, collection, cards } = await library();
    act(() => provider.setAdds([add('k1', collection)]));
    expect(cards.result.current.cards[0]).toMatchObject({ cover: DEFAULT_COVER });
    act(() => provider.setAdds([add('k1', collection, { aspect: 1 / Math.SQRT2 })]));
    expect(cards.result.current.cards[0]).toMatchObject({ cover: A5, shelf: Math.SQRT2 });
  });

  it('a book has the shape stored with it before its picture has loaded, and no picture is read for it', async () => {
    const { hand, cards } = await library();
    await act(() => hand('b1', 1 / Math.SQRT2));
    await act(() => hand('b2'));
    const [first, second] = ['b1', 'b2'].map((id) => cards.result.current.cards.find((card) => card.id === id));
    expect(first).toMatchObject({ cover: A5 });
    expect(second).toMatchObject({ cover: DEFAULT_COVER });
    expect(asked.some((url) => url.includes('b1'))).toBe(false);
    expect(asked.some((url) => url.includes('b2'))).toBe(true);
  });

  it('an add stands in its book\'s stored shape where its provider gives the shape only with the book', async () => {
    const { provider, collection, hand, cards } = await library();
    act(() => provider.setAdds([add('k1', collection, { progress: 0.6, bookId: 'b1' })]));
    await act(() => hand('b1', 1 / Math.SQRT2));
    expect(cards.result.current.cards).toMatchObject([{ id: addingCardId('k1'), cover: A5 }]);
  });
});

describe('one card per book while it is added', () => {
  // Each step a moment after the one before, as a provider's are.
  const later = (): void => { vi.setSystemTime(Date.now() + 10); };
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('a book handed in before its add names it waits behind the add, and then takes the add\'s cell', async () => {
    const { provider, collection, hand, cards } = await library();
    await act(() => hand('old'));
    later();
    act(() => provider.setAdds([add('k1', collection)]));
    later();
    await act(() => hand('b1'));
    expect(cards.result.current.cards.map((card) => card.id)).toEqual([addingCardId('k1'), 'old']);
    act(() => provider.setAdds([add('k1', collection, { progress: 0.6, bookId: 'b1' })]));
    expect(cards.result.current.cards.map((card) => card.id)).toEqual([addingCardId('k1'), 'old']);
    act(() => provider.setAdds([]));
    expect(cards.result.current.cards.find((card) => card.id === 'b1')).toMatchObject({ cellKey: addingCardId('k1') });
  });

  it('a book handed in while an add only waits its turn, or before the add began, is shown at once', async () => {
    const { provider, collection, hand, cards } = await library();
    await act(() => hand('before'));
    later();
    act(() => provider.setAdds([add('k1', collection, { progress: null })]));
    later();
    await act(() => hand('b1'));
    expect(cards.result.current.cards.map((card) => card.id).sort()).toEqual([addingCardId('k1'), 'b1', 'before']);
  });
});

const book = (fields: Partial<BookAsset> = {}): BookAsset => ({
  id: 'b1', name: 'Field Guide', type: 'books', thumbnailUrl: 'app://covers/b1.png', tags: [], folderId: null, modifiedAt: 0,
  status: null, cover: A5, shelf: Math.SQRT2, ...fields,
});

const handlers = (): AssetCardHandlers => ({
  onSelect: vi.fn(), onContextMenu: vi.fn(), onOpen: vi.fn(), onDelete: vi.fn(), onDragStart: vi.fn(), onDragEnd: vi.fn(),
  onSpawnCountChange: vi.fn(), onOpenStatblock: vi.fn(), onArtNeeded: vi.fn(),
});

describe('the cover taking the place of its skeleton', () => {
  it('keeps the skeleton and the book\'s name until the picture has decoded, then lets the picture fade in over them', async () => {
    let decode = (): void => undefined;
    vi.spyOn(HTMLImageElement.prototype, 'decode', 'get').mockReturnValue(() => new Promise<void>((resolve) => { decode = resolve; }));
    render(<TooltipProvider><AssetCard asset={book({ thumbnailUrl: 'app://covers/fresh-b1.png' })} isSelected={false} isDragging={false} spawnCount={1} {...handlers()} /></TooltipProvider>);
    const thumb = screen.getByRole('option').querySelector('.atlas-asset-card-thumb');
    const held = (): Element | null | undefined => thumb?.querySelector('.atlas-image-placeholder-held');
    const picture = thumb?.querySelector('img');
    expect(held()?.querySelector('.atlas-skeleton[data-live]')).not.toBeNull();
    expect(held()?.textContent).toBe('Field Guide');
    fireEvent.load(picture!);
    expect(picture?.hasAttribute('data-shown')).toBe(false);
    expect(held()?.hasAttribute('data-settled')).toBe(false);
    await act(async () => decode());
    expect(picture?.hasAttribute('data-shown')).toBe(true);
    expect(held()?.hasAttribute('data-settled')).toBe(true);
  });

  it('a book\'s shape and drop are set on its grid cell, where a card that takes the cell finds them', () => {
    render(
      <GridCells
        placed={[{ asset: book({ cover: { width: 6, height: 9 }, shelf: 1.75 }), column: 0, row: 0, y: 0 }]}
        renderCard={() => null} tabbableId={null} setSize={1} columns={1} cardWidth={200} pitchX={210}
        listChanged={false} shownIds={{ current: new Set() }} firstVisibleRow={0} still
      />,
    );
    const cell = document.querySelector<HTMLElement>('.atlas-asset-grid-cell');
    expect(Number(cell?.style.getPropertyValue('--atlas-cover-share'))).toBeCloseTo(1.5);
    expect(Number(cell?.style.getPropertyValue('--atlas-cover-drop'))).toBeCloseTo(0.25);
  });
});

describe('the bar of a book being added', () => {
  const adding = (progress: number | null): BookAsset => ({ ...book({ id: addingCardId('k1'), thumbnailUrl: '' }), adding: { progress } });
  // The bar is drawn inside the cover, which assistive tech is not shown: the card's description says it is being added.
  const bar = (): Element | null => document.querySelector('[role="progressbar"]');
  const value = (): string | null | undefined => bar()?.getAttribute('aria-valuenow');

  it('never goes back, and shows nothing while the add waits its turn', () => {
    const { rerender } = render(<AddingBookCard asset={adding(null)} tabbable position={1} setSize={1} />);
    expect(bar()).toBeNull();
    rerender(<AddingBookCard asset={adding(0.6)} tabbable position={1} setSize={1} />);
    expect(value()).toBe('60');
    rerender(<AddingBookCard asset={adding(0.3)} tabbable position={1} setSize={1} />);
    expect(value()).toBe('60');
    rerender(<AddingBookCard asset={adding(0.9)} tabbable position={1} setSize={1} />);
    expect(value()).toBe('90');
    rerender(<AddingBookCard asset={adding(null)} tabbable position={1} setSize={1} />);
    expect(bar()).toBeNull();
  });
});
