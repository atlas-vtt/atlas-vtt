// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnyAsset } from '../../src/app/packages/components/asset-manager/types';
import { formatServiceAsset } from '../../src/app/packages/components/asset-manager/utils/assetFormatters';
import { AssetService } from '../../src/app/services/AssetService';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/ui/confirmDialog', () => ({
  confirmAction: vi.fn(async () => true),
}));

vi.mock('../../src/app/packages/components/asset-manager/utils/leavingFocus', () => ({
  planLeavingFocus: () => ({ restore: vi.fn(), afterLeaving: vi.fn() }),
}));

import { deleteAssets, type DeleteAssetsDeps } from '../../src/app/packages/components/asset-manager/contextMenus/deleteAssetsEntry';

describe('deleteAssets optimistic batch UI', () => {
  let vault: InMemoryApp;
  let service: AssetService;
  let cards: AnyAsset[];

  beforeEach(async () => {
    vault = createInMemoryApp();
    AssetService.resetInstance();
    service = AssetService.getInstance(vault.app);
    await service.initialize();
    const collection = AssetService.defaultCollectionId();
    cards = [];
    for (const name of ['Goblin', 'Orc', 'Wolf']) {
      const token = await service.addTokenAsset({ name, imagePath: `atlas-vtt/assets/${name}.webp`, collection, tags: [] });
      cards.push(formatServiceAsset(token, null, vault.app));
    }
  });

  it('removes all selected cards in one state update before vault deletion settles', async () => {
    let currentAssets = [...cards];
    let currentSelected: string[] = [cards[0]!.id, cards[1]!.id];
    let assetUpdates = 0;

    let finishDelete!: () => void;
    const deleteInVault = vi.spyOn(service, 'deleteAssets').mockImplementation(
      () => new Promise<void>((resolve) => {
        finishDelete = resolve;
      }),
    );
    const loadAssetsForActiveTab = vi.fn(async () => undefined);

    const deps: DeleteAssetsDeps = {
      app: vault.app,
      assetService: service,
      setAssets: (update) => {
        assetUpdates += 1;
        currentAssets = typeof update === 'function' ? update(currentAssets) : update;
      },
      setSelectedAssetIds: (update) => {
        currentSelected = typeof update === 'function' ? update(currentSelected) : update;
      },
      loadAssetsForActiveTab,
    };

    const pending = deleteAssets([currentAssets[0]!, currentAssets[1]!], deps);
    await vi.waitFor(() => expect(deleteInVault).toHaveBeenCalledTimes(1));

    // All deleted cards leave in a single update before the vault call resolves.
    expect(assetUpdates).toBe(1);
    expect(currentAssets.map((a) => a.name)).toEqual(['Wolf']);
    expect(currentSelected).toEqual([]);

    finishDelete();
    await pending;

    expect(assetUpdates).toBe(1);
    expect(loadAssetsForActiveTab).toHaveBeenCalledTimes(1);
  });

  it('restores cards when the vault batch delete fails', async () => {
    let currentAssets = cards.slice(0, 2);
    let currentSelected: string[] = currentAssets.map((card) => card.id);
    vi.spyOn(service, 'deleteAssets').mockRejectedValue(new Error('disk full'));

    const deps: DeleteAssetsDeps = {
      app: vault.app,
      assetService: service,
      setAssets: (update) => {
        currentAssets = typeof update === 'function' ? update(currentAssets) : update;
      },
      setSelectedAssetIds: (update) => {
        currentSelected = typeof update === 'function' ? update(currentSelected) : update;
      },
      loadAssetsForActiveTab: vi.fn(async () => undefined),
    };

    await deleteAssets([...currentAssets], deps);

    expect(currentAssets.map((a) => a.name)).toEqual(['Goblin', 'Orc']);
    expect(currentSelected).toEqual([]);
    await vi.waitFor(() => expect(document.querySelector('.atlas-toast__text')?.textContent).toBe('Failed to delete 2 items: disk full'));
  });
});
