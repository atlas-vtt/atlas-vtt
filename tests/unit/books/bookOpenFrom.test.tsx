// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { AssetCard } from '../../../src/app/packages/components/asset-manager/components/AssetCard';
import type { AssetCardHandlers } from '../../../src/app/packages/components/asset-manager/hooks/useAssetCardHandlers';
import type { BookAsset } from '../../../src/app/packages/components/asset-manager/types';
import { openBook } from '../../../src/app/packages/components/asset-manager/utils/bookActions';
import { TooltipProvider } from '../../../src/app/packages/components/primitives/tooltip';

const book: BookAsset = {
  id: 'a1', name: 'Monster Manual', type: 'books', thumbnailUrl: 'app://covers/a1.png', tags: [], folderId: null, modifiedAt: 0,
  status: null, cover: { width: 8.5, height: 11 }, shelf: 11 / 8.5,
};

/** A provider as another plugin hands it in, whose `open` takes the book alone: Atlas holds it through `books.setProvider`. */
function providerWith(open: (...args: unknown[]) => void): void {
  createAtlasApi({} as never, () => ({}) as never, '1.0.0').books.setProvider({
    id: 'reader', open, add: vi.fn(), drop: vi.fn(), status: () => null, subscribe: () => () => undefined, forget: async () => undefined, collectionChanged: vi.fn(),
  });
}

/** The book's card on the Books tab, its cover laid out at `box` (jsdom lays nothing out). */
function cardAt(box: DOMRect): void {
  const handlers: AssetCardHandlers = {
    onSelect: vi.fn(), onContextMenu: vi.fn(), onOpen: vi.fn(), onDelete: vi.fn(), onDragStart: vi.fn(), onDragEnd: vi.fn(),
    onSpawnCountChange: vi.fn(), onOpenStatblock: vi.fn(), onArtNeeded: vi.fn(),
  };
  render(<TooltipProvider><AssetCard asset={book} isSelected={false} isDragging={false} spawnCount={1} {...handlers} /></TooltipProvider>);
  vi.spyOn(screen.getByRole('option').querySelector('.atlas-asset-card-thumb')!, 'getBoundingClientRect').mockReturnValue(box);
}

afterEach(() => {
  cleanup();
  bookProvider.clear();
  vi.restoreAllMocks();
});

it('tells the provider where the book\'s cover stood, read before the asset manager closes and takes the card away', () => {
  const open = vi.fn();
  providerWith(open);
  cardAt(DOMRect.fromRect({ x: 120, y: 240, width: 150, height: 194 }));
  openBook(() => cleanup(), 'a1');
  expect(open.mock.calls).toEqual([['a1', { x: 120, y: 240, width: 150, height: 194 }]]);
});

it('calls a provider for a book with no card on screen as it always did, with the book alone', () => {
  const open = vi.fn();
  providerWith(open);
  openBook(() => undefined, 'a1');
  cardAt(DOMRect.fromRect({ x: 0, y: 0, width: 0, height: 0 }));
  openBook(() => undefined, 'a1');
  expect(open.mock.calls).toStrictEqual([['a1'], ['a1']]);
});
