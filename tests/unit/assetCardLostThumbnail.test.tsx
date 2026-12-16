// @vitest-environment jsdom
import React from 'react';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';
import { AssetCard } from '../../src/app/packages/components/asset-manager/components/AssetCard';
import type { AssetCardHandlers } from '../../src/app/packages/components/asset-manager/hooks/useAssetCardHandlers';
import { useArtPriority } from '../../src/app/packages/components/asset-manager/hooks/useArtPriority';
import type { TokenAsset } from '../../src/app/packages/components/asset-manager/types';
import { AssetService } from '../../src/app/services/AssetService';
import { AssetThumbnailService } from '../../src/app/services/AssetThumbnailService';
import { SettingsService } from '../../src/app/services/SettingsService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const ART = 'atlas-vtt/assets/wolf.webp';
const THUMBNAIL = 'atlas-vtt/assets/thumbnails/wolf.webp';

/** A token card whose thumbnail file was deleted outside Atlas after the grid loaded its assets. */
const wolf: TokenAsset = { id: 'wolf', name: 'Wolf', type: 'tokens', imageUrl: `app://local/${ART}`, thumbnailUrl: `app://local/${THUMBNAIL}`, modifiedAt: 0 };

function renderCard(asset: TokenAsset, onArtNeeded: (assetId: string) => void): (next: TokenAsset) => void {
  const handlers: AssetCardHandlers = {
    onSelect: vi.fn(), onContextMenu: vi.fn(), onOpen: vi.fn(), onDelete: vi.fn(), onDragStart: vi.fn(), onDragEnd: vi.fn(),
    onSpawnCountChange: vi.fn(), onOpenStatblock: vi.fn(), onArtNeeded,
  };
  const card = (shown: TokenAsset): React.JSX.Element => (
    <TooltipProvider>
      <AssetCard asset={shown} isSelected={false} isDragging={false} spawnCount={1} {...handlers} />
    </TooltipProvider>
  );
  const { rerender } = render(card(asset));
  return (next) => rerender(card(next));
}

const shownImage = (): HTMLImageElement | null => document.querySelector('.atlas-token-image-wrapper img');
const placeholder = (): Element | null => document.querySelector('.atlas-token-image-wrapper .atlas-image-placeholder');

describe('a token card whose thumbnail file is gone', () => {
  it('shows the placeholder of art being made and asks for its art', () => {
    const onArtNeeded = vi.fn();
    renderCard(wolf, onArtNeeded);

    fireEvent.error(shownImage()!);

    expect(shownImage()).toBeNull();
    expect(placeholder()).not.toBeNull();
    expect(onArtNeeded).toHaveBeenCalledWith('wolf');
  });

  it('shows the thumbnail made anew once its list has it', () => {
    const show = renderCard(wolf, vi.fn());
    fireEvent.error(shownImage()!);

    show({ ...wolf, thumbnailUrl: `app://local/${THUMBNAIL}?2` });

    expect(shownImage()?.getAttribute('src')).toBe(`app://local/${THUMBNAIL}?2`);
  });
});

describe('the art a card asks for', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    AssetService.resetInstance();
  });

  async function library(render: () => Promise<ArrayBuffer>): Promise<{ report: (assetId: string) => void; renders: ReturnType<typeof vi.fn>; files: Map<string, string> }> {
    const { app, files } = createInMemoryApp({ files: { [ART]: 'RIFF____WEBPVP8 wolf' } });
    await new SettingsService(app).initialize();
    const assets = AssetService.getInstance(app);
    await assets.initialize();
    await assets.addTokenAsset({ name: 'Wolf', imagePath: ART, thumbnailPath: THUMBNAIL, tags: [], collection: assets.getDefaultCollectionId() }, { id: 'wolf' });
    const renders = vi.fn(render);
    vi.spyOn(AssetThumbnailService, 'getInstance').mockReturnValue(new AssetThumbnailService(app, assets, renders));
    const { result } = renderHook(() => useArtPriority(app, assets));
    return { report: (assetId) => { act(() => { result.current(assetId); }); }, renders, files };
  }

  it('is made again when its thumbnail file is gone', async () => {
    const { report, files } = await library(async () => new TextEncoder().encode('RIFF____WEBPVP8 thumb').buffer);
    const thumbnails = (): string[] => [...files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/thumbnails/'));
    expect(thumbnails()).toEqual([]);

    report('wolf');

    await waitFor(() => expect(thumbnails()).toHaveLength(1));
  });

  it('is not tried again after it could not be made', async () => {
    const { report, renders } = await library(() => Promise.reject(new Error('undecodable')));
    report('wolf');
    await waitFor(() => expect(renders).toHaveBeenCalledTimes(1));
    await act(async () => { await renders.mock.results[0]!.value.catch(() => undefined); });

    report('wolf');
    await act(async () => { await Promise.resolve(); });

    expect(renders).toHaveBeenCalledTimes(1);
  });
});
