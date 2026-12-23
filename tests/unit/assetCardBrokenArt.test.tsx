// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';
import { AssetCard } from '../../src/app/packages/components/asset-manager/components/AssetCard';
import type { AssetCardHandlers } from '../../src/app/packages/components/asset-manager/hooks/useAssetCardHandlers';
import type { AnyAsset } from '../../src/app/packages/components/asset-manager/types';

function renderCard(asset: AnyAsset): AssetCardHandlers {
  const handlers: AssetCardHandlers = {
    onSelect: vi.fn(), onContextMenu: vi.fn(), onOpen: vi.fn(), onDelete: vi.fn(), onDragStart: vi.fn(), onDragEnd: vi.fn(),
    onSpawnCountChange: vi.fn(), onOpenStatblock: vi.fn(), onArtNeeded: vi.fn(),
  };
  render(
    <TooltipProvider>
      <AssetCard asset={asset} isSelected={false} isDragging={false} spawnCount={1} {...handlers} />
    </TooltipProvider>,
  );
  return handlers;
}

const art = (): HTMLImageElement | null => document.querySelector('.atlas-asset-card-thumb img');
const letter = (): string | null => document.querySelector('.atlas-asset-card-thumb .atlas-asset-placeholder-icon')?.textContent ?? null;

describe('a card whose picture fails to load', () => {
  it('shows a token the letter placeholder in place of an empty ring, and waits for nothing', () => {
    const handlers = renderCard({ id: 'wolf', name: 'Wolf', type: 'tokens', imageUrl: 'app://local/wolf.webp', thumbnailUrl: 'app://local/thumbnails/wolf.webp', modifiedAt: 0 });

    fireEvent.error(art()!);

    expect(art()).toBeNull();
    expect(letter()).toBe('W');
    expect(document.querySelector('.atlas-asset-card-thumb .atlas-image-placeholder')).toBeNull();
    expect(handlers.onArtNeeded).not.toHaveBeenCalled();
  });

  it('shows a map the same letter placeholder', () => {
    renderCard({ id: 'keep', name: 'keep', type: 'maps', imageUrl: 'app://local/keep.webp', thumbnailUrl: 'app://local/thumbnails/keep.webp', modifiedAt: 0 });

    fireEvent.error(art()!);

    expect(art()).toBeNull();
    expect(letter()).toBe('K');
  });
});
