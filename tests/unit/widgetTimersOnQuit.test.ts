// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Plugin } from 'obsidian';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { AssetService } from '../../src/app/services/AssetService';
import { WidgetSyncService } from '../../src/app/services/WidgetSyncService';
import { registerWidgetTimerQuit } from '../../src/app/plugin/widgetTimerQuit';
import type { WidgetRecord } from '../../src/app/utils/collectionWidgets';
import { startedTimer } from '../../src/app/utils/timerWidget';
import type { TimerWidget } from '../../src/app/types/widgetTypes';
import { QuitTasks } from '../helpers/obsidianQuit';
import { Bus } from './statblocks/notes/noteHarness';

const torch: TimerWidget = {
  id: 'torch', type: 'timer', label: 'Torch', icon: 'hourglass', scope: 'scene',
  visible: true, visibleToPlayers: true, value: 3600, duration: 3600, direction: 'down', order: 0,
};
const sharedTorch: TimerWidget = { ...torch, id: 'shared', scope: 'collection' };
const CAVE = 'atlas-vtt/collections/campaign/scenes/cave.atlasmap';

interface Table {
  workspace: Bus;
  cave: ViewAtlasStore;
  /** What the collection's settings were last written with. */
  savedLibrary: () => WidgetRecord | undefined;
}

/** One view showing a scene of a collection whose library holds a collection-wide timer, and Atlas wired to Obsidian's quit. */
async function setup(): Promise<Table> {
  const { app } = createInMemoryApp();
  const workspace = new Bus();
  Object.assign(app.workspace, { on: workspace.on, offref: workspace.offref, trigger: workspace.trigger });
  let savedLibrary: WidgetRecord | undefined;
  vi.spyOn(AssetService, 'getInstance').mockReturnValue({
    initialize: () => Promise.resolve(),
    getCollectionForMap: (path: string) => path.match(/collections\/([^/]+)\//)?.[1] ?? null,
    getCollectionSettings: () => ({ conditions: [], widgets: savedLibrary ?? { shared: sharedTorch } }),
    updateCollectionSettings: (_id: string, settings: { widgets: WidgetRecord }) => {
      savedLibrary = settings.widgets;
      return Promise.resolve();
    },
  } as never);
  const plugin = { app, registerEvent: () => undefined } as unknown as Plugin;
  const sync = new WidgetSyncService(plugin);
  registerWidgetTimerQuit(plugin);

  const cave = createViewAtlasStore(app, 'map');
  cave.getState().setPersistenceEnabled(false);
  sync.registerStore('map', cave);
  const state = cave.getState();
  state.setMapLoading(true);
  state.setMapPath(CAVE);
  cave.setState({ widgetSettings: { ...state.widgetSettings, widgets: { torch } } });
  cave.getState().setMapLoaded(true);
  cave.getState().setMapLoading(false);
  await vi.advanceTimersByTimeAsync(0);
  return { workspace, cave, savedLibrary: () => savedLibrary };
}

const timer = (store: ViewAtlasStore, id: string): TimerWidget => store.getState().widgetSettings.widgets[id] as TimerWidget;
const start = (store: ViewAtlasStore, id: string): void => store.getState().setTimerState(id, startedTimer(timer(store, id), Date.now()));

function quit(workspace: Bus): QuitTasks {
  const tasks = new QuitTasks();
  workspace.trigger('quit', tasks);
  return tasks;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('running timers when Obsidian quits', () => {
  it('has Obsidian wait until every running timer is saved paused at the time it has left', async () => {
    const table = await setup();
    const sceneSaved = vi.spyOn(table.cave, 'flushStorage');
    start(table.cave, 'torch');
    start(table.cave, 'shared');
    vi.setSystemTime(Date.now() + 30_000);

    const tasks = quit(table.workspace);

    expect(tasks.isEmpty()).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    await tasks.promise();
    expect(timer(table.cave, 'torch')).toEqual({ ...torch, value: 3570 });
    expect(sceneSaved).toHaveBeenCalled();
    expect(table.savedLibrary()?.shared).toEqual({ ...sharedTorch, value: 3570 });
  });

  // A task of any kind keeps Obsidian running on macOS after its last window closed (quitTasks.ts).
  it('gives Obsidian nothing to wait for while no timer runs', async () => {
    const table = await setup();

    expect(quit(table.workspace).isEmpty()).toBe(true);
  });
});
