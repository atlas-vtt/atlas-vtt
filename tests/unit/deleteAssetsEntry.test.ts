// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { AnyAsset, TokenAsset } from '../../src/app/packages/components/asset-manager/types';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/ui/confirmDialog', () => ({
  confirmAction: vi.fn(async () => true),
}));

vi.mock('../../src/app/packages/components/asset-manager/utils/leavingFocus', () => ({
  planLeavingFocus: () => ({ restore: vi.fn(), afterLeaving: vi.fn() }),
}));

import { deleteAssets, type DeleteAssetsDeps } from '../../src/app/packages/components/asset-manager/contextMenus/deleteAssetsEntry';

const tokenCard = (id: string, name: string): TokenAsset => ({
  id,
  name,
  type: 'tokens',
  imageUrl: '',
  imagePath: `atlas-vtt/assets/${id}.webp`,
  tags: [],
  folderId: null,
  modifiedAt: 0,
});

describe('deleteAssets optimistic batch UI', () => {
  it('removes all selected cards in one state update before vault deletion settles', async () => {
    const vault = createInMemoryApp();
    let currentAssets: AnyAsset[] = [tokenCard('t1', 'Goblin'), tokenCard('t2', 'Orc'), tokenCard('t3', 'Wolf')];
    let currentSelected: string[] = ['t1', 't2'];
    let assetUpdates = 0;

    let finishDelete!: (ok: boolean) => void;
    const deleteAssetsFromVault = vi.fn(
      () => new Promise<boolean>((resolve) => {
        finishDelete = resolve;
      }),
    );
    const loadAssetsForActiveTab = vi.fn(async () => undefined);

    const deps: DeleteAssetsDeps = {
      app: vault.app,
      assetService: null,
      setAssets: (update) => {
        assetUpdates += 1;
        currentAssets = typeof update === 'function' ? update(currentAssets) : update;
      },
      setSelectedAssetIds: (update) => {
        currentSelected = typeof update === 'function' ? update(currentSelected) : update;
      },
      deleteAssetsFromVault,
      loadAssetsForActiveTab,
    };

    const pending = deleteAssets([currentAssets[0]!, currentAssets[1]!], deps);
    await vi.waitFor(() => expect(deleteAssetsFromVault).toHaveBeenCalledTimes(1));

    // All deleted cards leave in a single update before the vault call resolves.
    expect(assetUpdates).toBe(1);
    expect(currentAssets.map((a) => a.id)).toEqual(['t3']);
    expect(currentSelected).toEqual([]);

    finishDelete(true);
    await pending;

    expect(assetUpdates).toBe(1);
    expect(loadAssetsForActiveTab).toHaveBeenCalledTimes(1);
  });

  it('restores cards when the vault batch delete fails', async () => {
    const vault = createInMemoryApp();
    let currentAssets: AnyAsset[] = [tokenCard('t1', 'Goblin'), tokenCard('t2', 'Orc')];
    let currentSelected: string[] = ['t1', 't2'];

    const deps: DeleteAssetsDeps = {
      app: vault.app,
      assetService: null,
      setAssets: (update) => {
        currentAssets = typeof update === 'function' ? update(currentAssets) : update;
      },
      setSelectedAssetIds: (update) => {
        currentSelected = typeof update === 'function' ? update(currentSelected) : update;
      },
      deleteAssetsFromVault: vi.fn(async () => false),
      loadAssetsForActiveTab: vi.fn(async () => undefined),
    };

    await deleteAssets([...currentAssets], deps);

    expect(currentAssets.map((a) => a.id)).toEqual(['t1', 't2']);
    expect(currentSelected).toEqual([]);
  });
});
