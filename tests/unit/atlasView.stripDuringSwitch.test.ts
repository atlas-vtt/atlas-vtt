// @vitest-environment jsdom
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { fakeMapRenderer, loadedMap } from '../helpers/fakeMapRenderer';

vi.mock('../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));

import { AtlasView } from '../../src/app/atlas-view';
import { MapLoader, type LoadedMap } from '../../src/app/MapLoader';
import { migrateMapFile, type PersistedMapEnvelope } from '../../src/app/services/MapPersistence';
import { MapService } from '../../src/app/services/MapService';
import { removeTokenPlacements } from '../../src/app/services/tokenAssetPlacements';
import { createViewAtlasStore, type ViewAtlasState } from '../../src/app/storeFactory';
import { createTabMetaStore } from '../../src/app/stores/tabMetaStore';

const CAVE = 'maps/cave.atlasmap';
const TOWER = 'maps/tower.atlasmap';
const MAGE_ART = 'tokens/mage.png';

const sceneFile = (path: string, tokens: string[]): string => JSON.stringify({
  version: 4,
  state: {
    schema: 'atlas-vtt', version: 4, mapPath: path, background: null, grid: null,
    objects: {
      tokens: Object.fromEntries(tokens.map((id) => [id, { id, kind: 'token', x: 0, y: 0, imagePath: `tokens/${id}.png` }])),
      fog: {}, pins: {}, texts: {}, drawings: {}, walls: {}, lights: {},
    },
    camera: { x: 0, y: 0, scale: 1 },
  },
});

const savedTokens = (files: Map<string, string>, path: string): string[] =>
  Object.keys((JSON.parse(files.get(path) ?? '{}') as { state: ViewAtlasState }).state.objects.tokens);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const savedImages = (files: Map<string, string>, path: string): string[] =>
  Object.values((JSON.parse(files.get(path) ?? '{}') as { state: ViewAtlasState }).state.objects.tokens).map((token) => token.imagePath ?? '');

/** A view showing the cave, its saves settled, whose next write of the cave's file waits until it is released. */
async function caveOpenWithSlowWrites() {
  const { app, files } = createInMemoryApp({ files: { [CAVE]: sceneFile(CAVE, ['mage', 'orc']), [TOWER]: sceneFile(TOWER, []) } });
  app.vault.getFileByPath = app.vault.getAbstractFileByPath;
  app.vault.getFolderByPath = app.vault.getAbstractFileByPath;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(MapLoader.load).mockImplementation(async (_app, path): Promise<LoadedMap> =>
    loadedMap(migrateMapFile((JSON.parse(files.get(path) ?? '{}') as PersistedMapEnvelope).state)));

  const store = createViewAtlasStore(app, 'strip-during-switch-test');
  const eventBus = new EventEmitter();
  eventBus.on('wait-for-tokens-loaded', (done: () => void) => done());
  const renderer = fakeMapRenderer();
  const rendererService = { getRenderer: () => renderer, isInitialized: () => true, getViewport: () => null };
  const mapService = new MapService(app, eventBus, store);
  const tabMetaStore = createTabMetaStore();
  const caveTab = tabMetaStore.getState().addTab(CAVE, 'Cave');
  const towerTab = tabMetaStore.getState().addTab(TOWER, 'Tower');
  tabMetaStore.getState().setActiveTab(caveTab);
  const view = Object.assign(Object.create(AtlasView.prototype) as AtlasView, {
    app, store, tabMetaStore, sceneRequests: 0, file: new TFile(CAVE),
    temporalCache: new Map(), viewportCache: new Map(), rememberOpened: () => {},
    _serviceManager: { getMapService: () => mapService, getRendererService: () => rendererService, flushSceneThumbnail: vi.fn() },
  });
  vi.mocked(app.workspace.getLeavesOfType).mockReturnValue([{ view } as never]);
  Object.assign(app.workspace, { requestSaveLayout: () => {} });

  await view.onLoadFile(new TFile(CAVE));
  expect(Object.keys(store.getState().objects.tokens)).toEqual(['mage', 'orc']);
  await vi.advanceTimersByTimeAsync(600);
  await store.flushStorage();

  // As the lighting does, the scene being left saves its explored memory; its file is slow to take it
  eventBus.on('map-unloading', () => store.setState({ exploredMask: 'data:image/png;base64,AAAA' } as Partial<ViewAtlasState>));
  const write = vi.mocked(app.vault.process).getMockImplementation()!;
  let caveWriteStarted: () => void = () => {};
  const caveWriting = new Promise<void>((resolve) => { caveWriteStarted = resolve; });
  let releaseCaveWrite: () => void = () => {};
  const caveWriteReleased = new Promise<void>((resolve) => { releaseCaveWrite = resolve; });
  vi.mocked(app.vault.process).mockImplementation(async (file, change) => {
    if (file.path === CAVE) {
      caveWriteStarted();
      await caveWriteReleased;
    }
    return write(file, change);
  });
  return { app, files, store, view, caveTab, towerTab, caveWriting, releaseCaveWrite };
}

it('a token delete that reaches a scene while a tab switch leaves it takes the placement out of its file', async () => {
  const { app, files, store, view, caveTab, towerTab, caveWriting, releaseCaveWrite } = await caveOpenWithSlowWrites();

  // The switch's load meets the delete while it saves the scene it leaves
  const switching = view.switchToTab(towerTab);
  await caveWriting;
  const deleting = removeTokenPlacements(app, [app.vault.getFileByPath(CAVE)!], [MAGE_ART]);
  // The delete changes the scene before its file takes what the load saves
  await vi.advanceTimersByTimeAsync(0);
  releaseCaveWrite();
  await switching;
  await deleting;
  await vi.advanceTimersByTimeAsync(600);
  await store.flushStorage();

  expect(store.getState().mapPath).toBe(TOWER);
  expect(savedTokens(files, CAVE)).toEqual(['orc']);

  await view.switchToTab(caveTab);
  expect(Object.keys(store.getState().objects.tokens)).toEqual(['orc']);
});

it('a change a tab switch meets while it saves the scene it leaves reaches that file before the switch ends, and never after', async () => {
  const { app, files, store, view, towerTab, caveWriting, releaseCaveWrite } = await caveOpenWithSlowWrites();

  // A token's art is renamed while the switch waits for the cave's file; the view follows the rename without saving at once
  const switching = view.switchToTab(towerTab);
  await caveWriting;
  view.handleFileRenamed('tokens/orc.png', 'tokens/orc-renamed.png', 'orc-renamed');
  releaseCaveWrite();
  await switching;

  expect(store.getState().mapPath).toBe(TOWER);
  expect(savedImages(files, CAVE)).toEqual(['tokens/mage.png', 'tokens/orc-renamed.png']);

  // The cave is closed now: a delete rewrites its file, and nothing the view held is written over that
  await removeTokenPlacements(app, [app.vault.getFileByPath(CAVE)!], [MAGE_ART]);
  await vi.advanceTimersByTimeAsync(600);
  await store.flushStorage();

  expect(savedTokens(files, CAVE)).toEqual(['orc']);
});
