// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App, Plugin } from 'obsidian';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { AssetService } from '../../src/app/services/AssetService';
import { SettingsService } from '../../src/app/services/SettingsService';
import { WidgetSyncService } from '../../src/app/services/WidgetSyncService';
import { createAtlasStorage } from '../../src/app/services/MapPersistence';
import { registerWidgetTimerQuit } from '../../src/app/plugin/widgetTimerQuit';
import type { WidgetRecord } from '../../src/app/utils/collectionWidgets';
import { startedTimer, timerRun } from '../../src/app/utils/timerWidget';
import type { TimerWidget } from '../../src/app/types/widgetTypes';
import { QuitTasks } from '../helpers/obsidianQuit';
import { Bus } from './statblocks/notes/noteHarness';

const torch: TimerWidget = {
  id: 'torch', type: 'timer', label: 'Torch', icon: 'hourglass', scope: 'scene',
  visible: true, visibleToPlayers: true, value: 3600, duration: 3600, direction: 'down', order: 0,
};
const sharedTorch: TimerWidget = { ...torch, id: 'shared', scope: 'collection' };
const scenePath = (collectionId: string, scene: string): string => `atlas-vtt/collections/${collectionId}/scenes/${scene}.atlasmap`;

/** Atlas over a vault whose files outlive it, as Obsidian's do across a quit. */
interface Atlas {
  app: App;
  workspace: Bus;
  sync: WidgetSyncService;
  assets: AssetService;
}

async function startAtlas(files: Record<string, string> = {}): Promise<Atlas & { files: Map<string, string> }> {
  AssetService.resetInstance();
  const { app, files: vault } = createInMemoryApp({ files });
  app.vault.getFileByPath = app.vault.getAbstractFileByPath;
  const workspace = new Bus();
  Object.assign(app.workspace, { on: workspace.on, offref: workspace.offref, trigger: workspace.trigger });
  await new SettingsService(app).initialize();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const plugin = { app, registerEvent: () => undefined } as unknown as Plugin;
  const sync = new WidgetSyncService(plugin);
  registerWidgetTimerQuit(plugin);
  return { app, workspace, sync, assets, files: vault };
}

/** Opens a scene in a new view, saving to its file, as AtlasView does. */
async function open(atlas: Atlas, viewId: string, path: string, widgets: WidgetRecord = {}): Promise<ViewAtlasStore> {
  const store = createViewAtlasStore(atlas.app, viewId);
  atlas.sync.registerStore(viewId, store);
  const state = store.getState();
  state.setMapLoading(true);
  state.setMapPath(path);
  store.setState({ widgetSettings: { ...state.widgetSettings, widgets } });
  store.getState().setMapLoaded(true);
  store.getState().setMapLoading(false);
  await vi.advanceTimersByTimeAsync(0);
  return store;
}

/** Leaves the view's scene for `path`, up to where the next scene is loaded and its loading screen still stands. */
function leaveBehindLoadingScreen(atlas: Atlas, viewId: string, store: ViewAtlasStore, path: string): void {
  const state = store.getState();
  state.setMapLoading(true);
  atlas.sync.leaveScene(viewId);
  state.setMapLoaded(false);
  state.setMapPath(path);
  store.setState({ widgetSettings: { ...state.widgetSettings, widgets: {} } });
  store.getState().setMapLoaded(true);
}

const timer = (store: ViewAtlasStore, id = 'torch'): TimerWidget => store.getState().widgetSettings.widgets[id] as TimerWidget;
const start = (store: ViewAtlasStore, id = 'torch'): void => store.getState().setTimerState(id, startedTimer(timer(store, id), Date.now()));
const pass = (ms: number): void => { vi.setSystemTime(Date.now() + ms); };

function quit(workspace: Bus): QuitTasks {
  const tasks = new QuitTasks();
  workspace.trigger('quit', tasks);
  return tasks;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); AssetService.resetInstance(); });

describe('running timers when Obsidian quits', () => {
  it('reopens every timer paused at the time it had left at the quit, read from the scene file and the collection settings', async () => {
    const atlas = await startAtlas();
    const collectionId = atlas.assets.getDefaultCollectionId();
    await atlas.assets.updateCollectionSettings(collectionId, { widgets: { shared: sharedTorch } });
    const cave = await open(atlas, 'map', scenePath(collectionId, 'cave'), { torch });
    start(cave);
    start(cave, 'shared');
    pass(30_000);

    const tasks = quit(atlas.workspace);
    expect(tasks.isEmpty()).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    await tasks.promise();

    const later = await startAtlas(Object.fromEntries(atlas.files));
    pass(3_600_000);
    const read = await createAtlasStorage<{ mapPath: string }, { widgetSettings: { widgets: WidgetRecord } }>(later.app, { getState: () => ({ mapPath: scenePath(collectionId, 'cave') }) }).getItem('atlas');
    expect(read?.state.widgetSettings.widgets.torch).toEqual({ ...torch, value: 3570 });
    const reopened = await open(later, 'map', scenePath(collectionId, 'cave'), read?.state.widgetSettings.widgets);
    expect(timer(reopened, 'shared')).toEqual({ ...sharedTorch, value: 3570 });
  });

  it('keeps every timer running when Obsidian stays open after its quit event, and a view closed later stops only what it alone shows', async () => {
    const atlas = await startAtlas();
    const collectionId = atlas.assets.getDefaultCollectionId();
    await atlas.assets.updateCollectionSettings(collectionId, { widgets: { shared: sharedTorch } });
    await atlas.app.vault.create(scenePath(collectionId, 'cave'), '{}');
    const cave = await open(atlas, 'map', scenePath(collectionId, 'cave'), { torch });
    const twin = await open(atlas, 'twin', scenePath(collectionId, 'cave'), { torch });
    start(cave);
    start(cave, 'shared');
    pass(30_000);

    const tasks = quit(atlas.workspace);
    await vi.advanceTimersByTimeAsync(0);
    await tasks.promise();
    pass(10_000);

    for (const store of [cave, twin]) {
      expect(timerRun(timer(store))).toBeDefined();
      expect(timerRun(timer(store, 'shared'))).toBeDefined();
    }
    atlas.sync.closeView('map');
    atlas.sync.unregisterStore('map');
    expect(timerRun(timer(twin))).toBeDefined();
    expect(timerRun(timer(twin, 'shared'))).toBeDefined();
  });

  it('saves the collection-wide timer of a collection a view is leaving behind the next scene\'s loading screen, at the moment the view left it', async () => {
    const atlas = await startAtlas();
    const first = atlas.assets.getDefaultCollectionId();
    const second = (await atlas.assets.createCollection('Second')).id;
    await atlas.assets.updateCollectionSettings(first, { widgets: { shared: sharedTorch } });
    const cave = await open(atlas, 'map', scenePath(first, 'cave'));
    start(cave, 'shared');
    pass(30_000);
    leaveBehindLoadingScreen(atlas, 'map', cave, scenePath(second, 'keep'));
    pass(5_000);

    const tasks = quit(atlas.workspace);
    expect(tasks.isEmpty()).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    await tasks.promise();

    const later = await startAtlas(Object.fromEntries(atlas.files));
    const shared = later.assets.getCollectionSettings(first).widgets?.shared as TimerWidget;
    expect(shared.value).toBe(3570);
  });

  // A task of any kind keeps Obsidian running on macOS after its last window closed (quitTasks.ts).
  it('gives Obsidian nothing to wait for while no timer runs', async () => {
    const atlas = await startAtlas();
    await open(atlas, 'map', scenePath(atlas.assets.getDefaultCollectionId(), 'cave'), { torch });

    expect(quit(atlas.workspace).isEmpty()).toBe(true);
  });
});
