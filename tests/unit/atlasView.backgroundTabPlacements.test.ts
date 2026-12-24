// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { AtlasView } from '../../src/app/atlas-view';
import { removeTokenPlacements } from '../../src/app/services/tokenAssetPlacements';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { runUntracked } from '../../src/app/stores/history';
import { createTabMetaStore } from '../../src/app/stores/tabMetaStore';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));

const CAVE = 'cave.atlasmap';
const TOWER = 'tower.atlasmap';
const sceneFile = (tokens: unknown): string => JSON.stringify({ version: 4, state: { objects: { tokens } } });

it('a scene in a background tab takes the history it keeps for that tab without the placements a delete strips', async () => {
  const { app, files } = createInMemoryApp({ files: { [CAVE]: sceneFile({}), [TOWER]: sceneFile({}) } });
  const store = createViewAtlasStore(app, `background-tab-${Math.random()}`);
  store.setState({ persistenceEnabled: false, mapLoaded: true, mapPath: CAVE });
  store.getState().addTokens([{ id: 'goblin', x: 0, y: 0, imagePath: 'goblin.webp' }]);
  store.getState().addTokens([{ id: 'orc', x: 0, y: 0, imagePath: 'orc.webp' }]);
  store.getState().setTokenPositions([{ id: 'goblin', x: 70, y: 0 }]);
  store.getState().setTokenPositions([{ id: 'orc', x: 140, y: 0 }]);
  files.set(CAVE, sceneFile(store.getState().objects.tokens));

  const tabMetaStore = createTabMetaStore();
  const caveTab = tabMetaStore.getState().addTab(CAVE, 'Cave');
  const towerTab = tabMetaStore.getState().addTab(TOWER, 'Tower');
  tabMetaStore.getState().setActiveTab(caveTab);
  /** The scene the store holds now goes, the file's comes; what `MapService.loadMap` does to the store. */
  const load = async (file: { path: string }): Promise<boolean> => {
    const { objects } = JSON.parse(files.get(file.path)!).state;
    runUntracked(store, () => store.setState({ objects: { ...store.getState().objects, tokens: objects.tokens }, mapPath: file.path }));
    store.temporal.getState().clear();
    return true;
  };
  const view = {
    app, tabMetaStore, store, file: { path: CAVE }, sceneRequests: 0,
    temporalCache: new Map(), viewportCache: new Map(),
    flushPendingSaves: async () => {}, saveViewportState: () => {}, rememberOpened: () => {}, performSceneLoad: load,
  };
  Object.setPrototypeOf(view, AtlasView.prototype);
  const atlasView = view as unknown as AtlasView;
  vi.mocked(app.workspace.getLeavesOfType).mockReturnValue([{ view } as never]);
  Object.assign(app.workspace, { requestSaveLayout: () => {} });

  await atlasView.switchToTab(towerTab);
  await removeTokenPlacements(app, [app.vault.getFileByPath(CAVE)!], ['goblin.webp']);
  await atlasView.switchToTab(caveTab);

  const positions = () => Object.fromEntries(Object.values(store.getState().objects.tokens).map((token) => [token.id, token.x]));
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
