// @vitest-environment jsdom
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { fakeMapRenderer } from '../helpers/fakeMapRenderer';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { MapService } from '../../src/app/services/MapService';
import type { RendererService } from '../../src/app/services/RendererService';
import type { CounterWidget } from '../../src/app/types/widgetTypes';

const SCENE = 'maps/cellar.atlasmap';

const torches: CounterWidget = {
  id: 'torches', type: 'counter', label: 'Torches', icon: 'flame', scope: 'scene',
  visible: true, visibleToPlayers: true, value: 3, order: 0,
};
const fear: CounterWidget = { ...torches, id: 'fear', label: 'Fear', scope: 'collection', value: 2, order: 1 };

function sceneFile(): string {
  return JSON.stringify({
    version: 4,
    state: {
      schema: 'atlas-vtt', version: 4, mapPath: SCENE, background: 'maps/cellar.png',
      grid: { enabled: true, visible: true, size: 70, offsetX: 0, offsetY: 0, opacity: 0.5 },
      objects: { tokens: { mage: { id: 'mage', kind: 'token', x: 1, y: 2, imagePath: 'tokens/mage.png' } }, fog: {}, pins: {}, texts: {}, drawings: {}, walls: {}, lights: {} },
      camera: { x: 0, y: 0, scale: 1 },
      widgetSettings: { widgets: { torches }, globalVisible: true, position: 'top', scale: 1 },
      widgetValues: { torches: 3 },
      fogLook: { picture: 'maps/mist.png', fit: 'tile', scale: 2 },
    },
  });
}

interface Harness { store: ViewAtlasStore; writes: () => number; saved: () => Record<string, unknown>; failNextWrite: () => void }

async function openScene(): Promise<Harness> {
  const { app, files } = createInMemoryApp({ files: { [SCENE]: sceneFile(), 'maps/cellar.png': '', 'maps/mist.png': '' } });
  app.vault.getFileByPath = app.vault.getAbstractFileByPath;
  app.vault.getFolderByPath = app.vault.getAbstractFileByPath;
  const store = createViewAtlasStore(app, 'scene-save-skips-unchanged-test');
  const eventBus = new EventEmitter();
  eventBus.on('wait-for-tokens-loaded', (done: () => void) => done());
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const renderer = fakeMapRenderer(() => undefined);
  const rendererService = { getRenderer: () => renderer } as unknown as RendererService;
  expect(await new MapService(app, eventBus, store).loadMap(rendererService, SCENE, { centerX: 0, centerY: 0, scale: 1 })).not.toBeNull();
  // A widget on in every scene: its definition lives in the collection, never in this file
  store.getState().addWidget(fear);
  store.getState().setWidgetValue('fear', 2);
  await save(store);
  return {
    store,
    writes: () => vi.mocked(app.vault.process).mock.calls.length + vi.mocked(app.vault.create).mock.calls.length,
    saved: () => (JSON.parse(files.get(SCENE) ?? '{}') as { state: Record<string, unknown> }).state,
    failNextWrite: () => { vi.mocked(app.vault.process).mockRejectedValueOnce(new Error('file is locked')); },
  };
}

async function save(store: ViewAtlasStore): Promise<void> {
  await vi.advanceTimersByTimeAsync(600);
  await store.flushStorage();
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('saving a scene with widgets and a fog picture', () => {
  it('leaves the file alone when only what the file does not hold changes', async () => {
    const harness = await openScene();
    const before = harness.writes();

    harness.store.getState().setSelection(['mage']);
    await save(harness.store);
    harness.store.getState().setActiveTool('measure');
    await save(harness.store);
    harness.store.getState().clearSelection();
    await save(harness.store);

    expect(harness.writes()).toBe(before);
  });

  it('still saves a changed widget, widget value and fog picture', async () => {
    const harness = await openScene();

    harness.store.getState().setWidgetValue('torches', 1);
    await save(harness.store);
    expect(harness.saved().widgetValues).toEqual({ torches: 1 });

    harness.store.getState().updateWidget('torches', { label: 'Candles' });
    await save(harness.store);
    const widgets = (harness.saved().widgetSettings as { widgets: Record<string, CounterWidget> }).widgets;
    expect(Object.keys(widgets)).toEqual(['torches']);
    expect(widgets.torches?.label).toBe('Candles');

    harness.store.getState().setFogLook({ kind: 'picture', path: 'maps/mist.png', fit: { mode: 'stretch' } });
    await save(harness.store);
    expect(harness.saved().fogLook).toEqual({ picture: 'maps/mist.png', fit: 'stretch' });
  });

  it('writes a change whose save failed with the next store change, even one the file does not hold', async () => {
    const harness = await openScene();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    harness.failNextWrite();
    harness.store.getState().updateToken('mage', { x: 42 });
    await save(harness.store);
    expect((harness.saved().objects as { tokens: Record<string, { x: number }> }).tokens.mage?.x).toBe(1);

    harness.store.getState().setSelection(['mage']);
    await save(harness.store);
    expect((harness.saved().objects as { tokens: Record<string, { x: number }> }).tokens.mage?.x).toBe(42);
  });
});
