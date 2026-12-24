// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { AtlasView } from '../../src/app/atlas-view';
import { removeTokenPlacements } from '../../src/app/services/tokenAssetPlacements';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { getHistoryStore, runHistoryTransaction } from '../../src/app/stores/history';
import type { TokenEntity } from '../../src/app/types';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));

/**
 * Once the placements of trashed art leave a scene's history, every undo left changes something
 * the GM sees: a step that only touched those tokens goes with them.
 */

const token = (id: string, x: number): TokenEntity => ({ id, kind: 'token', x, y: 0, imagePath: `${id}.webp` });

/** An open scene holding a goblin and an orc and, as one loaded from a file without them, no measurements; its history empty. */
function openScene(): { app: App; store: ViewAtlasStore } {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, `forgotten-steps-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  const { measures: _none, ...objects } = store.getState().objects;
  store.setState({ objects: { ...objects, tokens: { goblin: token('goblin', 0), orc: token('orc', 70) } } });
  const view = Object.setPrototypeOf({ store, file: { path: 'scene.atlasmap' }, temporalCache: new Map(), saveMap: async () => {} }, AtlasView.prototype) as AtlasView;
  vi.mocked(app.workspace.getLeavesOfType).mockReturnValue([{ view } as never]);
  getHistoryStore(store)!.getState().clear();
  return { app, store };
}

/** What the GM sees of the scene at each undo, from now back to the first step. */
function seenThroughUndo(store: ViewAtlasStore): string[] {
  const seen = (): string => {
    const { tokens, measures } = store.getState().objects;
    return JSON.stringify([Object.values(tokens).map((placed) => `${placed.id}@${placed.x}`), Object.keys(measures ?? {})]);
  };
  const views = [seen()];
  const history = getHistoryStore(store)!.getState();
  while (getHistoryStore(store)!.getState().pastStates.length > 0) {
    history.undo();
    views.push(seen());
  }
  return views;
}

const noUndoChangesNothing = (views: readonly string[]): boolean => views.every((view, i) => i === 0 || view !== views[i - 1]);

it('drops the step that only gave a deleted token an aura on a scene that had no measurements', async () => {
  const { app, store } = openScene();
  store.getState().setTokenAuras([{ tokenId: 'goblin', aura: 10, points: [{ x: 0, y: 0 }, { x: 70, y: 0 }] }]);
  store.getState().moveToken('orc', 140, 0);

  await removeTokenPlacements(app, [], ['goblin.webp']);

  const views = seenThroughUndo(store);
  expect(noUndoChangesNothing(views)).toBe(true);
  expect(views).toHaveLength(2);
});

it('drops the step of a deleted token\'s move in a fight, which also counted its movement', async () => {
  const { app, store } = openScene();
  for (const id of ['goblin', 'orc']) store.getState().addToInitiative({ tokenId: id, name: id, initiative: id === 'goblin' ? 20 : 10, initiativeModifier: 0, imagePath: '', isNPC: true });
  store.getState().startCombat();
  getHistoryStore(store)!.getState().clear();
  runHistoryTransaction(store, () => {
    store.getState().moveToken('goblin', 70, 0);
    store.getState().countTurnMove(['goblin'], 5);
  });
  store.getState().moveToken('orc', 140, 0);

  await removeTokenPlacements(app, [], ['goblin.webp']);

  const views = seenThroughUndo(store);
  expect(noUndoChangesNothing(views)).toBe(true);
  expect(views).toHaveLength(2);
});
