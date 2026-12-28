// @vitest-environment jsdom
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { Point, Texture, type EventSystem, type FederatedPointerEvent } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { fakeMapRenderer, loadedMap } from '../helpers/fakeMapRenderer';

vi.mock('../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));
// jsdom has no 2D canvas, so pin glyphs cannot be rasterised here.
vi.mock('../../src/app/pixi/utils/pinIconTexture', () => ({ createPinIconTexture: vi.fn(() => new Texture()) }));

import { AtlasView } from '../../src/app/atlas-view';
import { MapLoader, type LoadedMap } from '../../src/app/MapLoader';
import { PinRenderer } from '../../src/app/pixi/PinRenderer';
import { viewAudience } from '../helpers/viewAudience';
import { migrateMapFile, type PersistedMapEnvelope } from '../../src/app/services/MapPersistence';
import { MapService } from '../../src/app/services/MapService';
import { removeTokenPlacements } from '../../src/app/services/tokenAssetPlacements';
import { createViewAtlasStore, type ViewAtlasState } from '../../src/app/storeFactory';
import { createTabMetaStore } from '../../src/app/stores/tabMetaStore';

/** A token delete strips the placements of its art from an open scene's store and from its file, whether the view saves right then or not. */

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

const savedScene = (files: Map<string, string>, path: string): ViewAtlasState =>
  (JSON.parse(files.get(path) ?? '{}') as { state: ViewAtlasState }).state;
const savedTokens = (files: Map<string, string>, path: string): string[] => Object.keys(savedScene(files, path).objects.tokens);

let cleanup: (() => void) | null = null;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  cleanup?.();
  cleanup = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A view showing the cave, with the mage and the orc placed, its saves settled. */
async function caveOpen() {
  const { app, files } = createInMemoryApp({ files: { [CAVE]: sceneFile(CAVE, ['mage', 'orc']), [TOWER]: sceneFile(TOWER, []), 'Inn.md': '# Inn' } });
  app.vault.getFileByPath = app.vault.getAbstractFileByPath;
  app.vault.getFolderByPath = app.vault.getAbstractFileByPath;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(MapLoader.load).mockImplementation(async (_app, path): Promise<LoadedMap> =>
    loadedMap(migrateMapFile((JSON.parse(files.get(path) ?? '{}') as PersistedMapEnvelope).state)));

  const store = createViewAtlasStore(app, 'placement-strip-test');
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
    app, leaf: {}, store, tabMetaStore, sceneRequests: 0, file: new TFile(CAVE),
    temporalCache: new Map(), viewportCache: new Map(), rememberOpened: () => {},
    _serviceManager: { getMapService: () => mapService, getRendererService: () => rendererService, flushSceneThumbnail: vi.fn() },
  });
  vi.mocked(app.workspace.getLeavesOfType).mockReturnValue([{ view } as never]);
  Object.assign(app.workspace, { requestSaveLayout: () => {} });

  await view.onLoadFile(new TFile(CAVE));
  expect(Object.keys(store.getState().objects.tokens)).toEqual(['mage', 'orc']);
  await vi.advanceTimersByTimeAsync(600);
  await store.flushStorage();
  return { app, files, store, view, eventBus, caveTab, towerTab };
}

const cave = (app: ReturnType<typeof createInMemoryApp>['app']): TFile => app.vault.getFileByPath(CAVE)!;
const cavesWrites = (app: ReturnType<typeof createInMemoryApp>['app']): number =>
  vi.mocked(app.vault.process).mock.calls.filter(([file]) => file.path === CAVE).length;

it('a token delete that reaches a scene while a tab switch leaves it takes the placement out of its file', async () => {
  const { app, files, store, view, eventBus, caveTab, towerTab } = await caveOpen();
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

  // The switch's load meets the delete while it saves the scene it leaves
  const switching = view.switchToTab(towerTab);
  await caveWriting;
  const deleting = removeTokenPlacements(app, [cave(app)], [MAGE_ART]);
  // The delete changes the scene before its file takes what the load saves
  await vi.advanceTimersByTimeAsync(0);
  releaseCaveWrite();
  await switching;
  await deleting;
  await vi.advanceTimersByTimeAsync(600);
  await store.flushStorage();

  expect(store.getState().mapPath).toBe(TOWER);
  expect(savedTokens(files, CAVE)).toEqual(['orc']);
  expect(savedScene(files, CAVE).exploredMask).toBe('data:image/png;base64,AAAA');

  await view.switchToTab(caveTab);
  expect(Object.keys(store.getState().objects.tokens)).toEqual(['orc']);
});

it('a token delete that reaches a scene while the GM drags a pin on it takes the placement out of its file, and the drag\'s save keeps it out', async () => {
  const { app, files, store } = await caveOpen();
  const pinId = store.getState().addNotePin(10, 20, 'Inn.md');
  await vi.advanceTimersByTimeAsync(600);
  await store.flushStorage();
  const events = { domElement: document.createElement('canvas') } as unknown as EventSystem;
  const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, events });
  const pins = new PinRenderer(viewport, new EventEmitter(), store, viewAudience(store).audience);
  cleanup = () => { pins.destroy(); viewport.destroy(); };
  const pointer = (x: number, y: number): FederatedPointerEvent =>
    ({ button: 0, pointerType: 'mouse', global: new Point(x, y), clientX: x, clientY: y } as unknown as FederatedPointerEvent);

  pins.handleViewportPinPointerDown(pinId, pointer(100, 100));
  viewport.emit('pointermove', pointer(150, 150));
  await removeTokenPlacements(app, [cave(app)], [MAGE_ART]);

  expect(Object.keys(store.getState().objects.tokens)).toEqual(['orc']);
  expect(savedTokens(files, CAVE)).toEqual(['orc']);

  viewport.emit('pointerup', pointer(150, 150));
  await vi.advanceTimersByTimeAsync(600);
  await store.flushStorage();

  expect(savedTokens(files, CAVE)).toEqual(['orc']);
  expect(savedScene(files, CAVE).objects.pins[pinId]).toMatchObject({ x: 60, y: 70 });
});

it('a token delete strips a scene whose view saves in one write of its file', async () => {
  const { app, files } = await caveOpen();
  const before = cavesWrites(app);

  await removeTokenPlacements(app, [cave(app)], [MAGE_ART]);

  expect(savedTokens(files, CAVE)).toEqual(['orc']);
  expect(cavesWrites(app) - before).toBe(1);
});
