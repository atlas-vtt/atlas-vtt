// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { AtlasView } from '../../src/app/atlas-view';
import { AssetService } from '../../src/app/services/AssetService';
import { carryOutAssetDelete, planAssetDelete } from '../../src/app/services/assetDelete';
import { removeTokenPlacements } from '../../src/app/services/tokenAssetPlacements';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));

/**
 * A token whose art a delete trashes leaves the scenes that place it for good: no undo or redo
 * brings the placement back, while what the GM did to the rest of the scene stays undoable.
 */

const SCENE = 'scene.atlasmap';

/** An open scene where the GM placed a goblin and an orc, moved the goblin and then the orc. */
function openScene(): { app: App; store: ViewAtlasStore; positions: () => Record<string, number> } {
  const { app } = createInMemoryApp({ files: { [SCENE]: JSON.stringify({ version: 4, state: { objects: { tokens: {} } } }), 'goblin.webp': 'GOBLIN' } });
  const store = createViewAtlasStore(app, `placements-history-${Math.random()}`);
  store.setState({ persistenceEnabled: false, mapLoaded: true, mapPath: SCENE });
  store.getState().addTokens([{ id: 'goblin', x: 0, y: 0, imagePath: 'goblin.webp' }]);
  store.getState().addTokens([{ id: 'orc', x: 0, y: 0, imagePath: 'orc.webp' }]);
  store.getState().setTokenPositions([{ id: 'goblin', x: 70, y: 0 }]);
  store.getState().setTokenPositions([{ id: 'orc', x: 140, y: 0 }]);
  const view = Object.setPrototypeOf({ store, file: { path: SCENE }, temporalCache: new Map(), saveMap: async () => {} }, AtlasView.prototype) as AtlasView;
  vi.mocked(app.workspace.getLeavesOfType).mockReturnValue([{ view } as never]);
  const positions = () => Object.fromEntries(Object.values(store.getState().objects.tokens).map((token) => [token.id, token.x]));
  return { app, store, positions };
}

describe('the placements of art a delete trashes, in an open scene', () => {
  it('never come back by undo or redo, and the GM keeps undoing the rest', async () => {
    const { app, store, positions } = openScene();
    const scene = app.vault.getFileByPath(SCENE)!;

    await removeTokenPlacements(app, [scene], ['goblin.webp']);
    expect(positions()).toEqual({ orc: 140 });

    const { undo, redo } = store.temporal.getState();
    const seen: Record<string, number>[] = [];
    while (store.temporal.getState().pastStates.length > 0) {
      undo();
      seen.push(positions());
    }
    while (store.temporal.getState().futureStates.length > 0) {
      redo();
      seen.push(positions());
    }

    expect(seen).toEqual([{ orc: 0 }, {}, { orc: 0 }, { orc: 140 }]);
  });

  it('never come back by redo when the GM had undone placing them before the delete', async () => {
    const { app, store, positions } = openScene();
    AssetService.resetInstance();
    const assets = AssetService.getInstance(app);
    await assets.initialize();
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: 'goblin.webp', collection: AssetService.defaultCollectionId(), tags: [] });
    const { undo, redo } = store.temporal.getState();
    for (let i = 0; i < 4; i++) undo();
    expect(positions()).toEqual({});

    await carryOutAssetDelete(app, assets, await planAssetDelete(app, assets, [goblin.id]));
    expect(app.vault.getFileByPath('goblin.webp')).toBeNull();

    const seen: Record<string, number>[] = [];
    while (store.temporal.getState().futureStates.length > 0) {
      redo();
      seen.push(positions());
    }
    expect(seen).toEqual([{ orc: 0 }, { orc: 140 }]);
  });

  it('leave the scene once the index no longer names the token and before its art goes to the trash', async () => {
    const { app, store } = openScene();
    AssetService.resetInstance();
    const assets = AssetService.getInstance(app);
    await assets.initialize();
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: 'goblin.webp', collection: AssetService.defaultCollectionId(), tags: [] });
    await app.vault.process(app.vault.getFileByPath(SCENE)!, () => JSON.stringify({ version: 4, state: { objects: store.getState().objects } }));
    const plan = await planAssetDelete(app, assets, [goblin.id]);
    const leaving: { indexed: boolean; art: boolean }[] = [];
    store.subscribe((state) => {
      if (!state.objects.tokens.goblin && leaving.length === 0) {
        leaving.push({ indexed: assets.loadedTokenAssets().some((token) => token.id === goblin.id), art: !!app.vault.getFileByPath('goblin.webp') });
      }
    });

    await carryOutAssetDelete(app, assets, plan);

    expect(leaving).toEqual([{ indexed: false, art: true }]);
    expect(app.vault.getFileByPath('goblin.webp')).toBeNull();
  });
});
