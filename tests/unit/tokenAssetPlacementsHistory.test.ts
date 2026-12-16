import { describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import { removeTokenPlacements } from '../../src/app/services/tokenAssetPlacements';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { createInMemoryApp } from '../mocks/inMemoryVault';

/**
 * A token whose art a delete trashes leaves the scenes that place it for good: no undo or redo
 * brings the placement back, while what the GM did to the rest of the scene stays undoable.
 */

const SCENE = 'scene.atlasmap';

/** An open scene where the GM placed a goblin and an orc, moved the goblin and then the orc. */
function openScene(): { app: App; store: ViewAtlasStore; positions: () => Record<string, number> } {
  const { app } = createInMemoryApp({ files: { [SCENE]: JSON.stringify({ version: 4, state: { objects: { tokens: {} } } }) } });
  const store = createViewAtlasStore(app, `placements-history-${Math.random()}`);
  store.setState({ persistenceEnabled: false, mapLoaded: true });
  store.getState().addTokens([{ id: 'goblin', x: 0, y: 0, imagePath: 'goblin.webp' }]);
  store.getState().addTokens([{ id: 'orc', x: 0, y: 0, imagePath: 'orc.webp' }]);
  store.getState().setTokenPositions([{ id: 'goblin', x: 70, y: 0 }]);
  store.getState().setTokenPositions([{ id: 'orc', x: 140, y: 0 }]);
  const view = { getViewType: () => 'atlas-vtt', atlasStore: store, file: { path: SCENE }, getStore: () => store, saveMap: async () => {} };
  (app as unknown as { workspace: unknown }).workspace = { getLeavesOfType: () => [{ view }] };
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
});
