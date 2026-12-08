// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readSceneWeather, WEATHER_START } from '../../../src/app/lighting/sceneWeather';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import { getHistoryStore } from '../../../src/app/stores/history';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const SCENE = 'atlas-vtt/collections/default/Storm.atlasmap';

const sceneFile = (state: Record<string, unknown>): string => JSON.stringify({
  version: 4,
  state: { schema: 'atlas-vtt', version: 4, mapPath: SCENE, background: null, grid: null, objects: {}, camera: { x: 0, y: 0, scale: 1 }, ...state },
});

async function load(content: string): Promise<ReturnType<typeof createViewAtlasStore>> {
  const vault = createInMemoryApp();
  vault.files.set(SCENE, content);
  const store = createViewAtlasStore(vault.app, `scene-weather-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.getState().setMapPath(SCENE);
  await store.rehydrateFromFile();
  return store;
}

function saved(store: ReturnType<typeof createViewAtlasStore>): Record<string, unknown> {
  store.setState({ persistenceEnabled: true });
  return store.persist.getOptions().partialize!(store.getState()) as Record<string, unknown>;
}

describe('reading a scene\'s weather', () => {
  it('takes a kind it knows with its wind and density', () => {
    expect(readSceneWeather({ kind: 'rain', direction: 200, speed: 0.8, density: 0.25 })).toEqual({ kind: 'rain', direction: 200, speed: 0.8, density: 0.25 });
  });

  it('reads a missing or broken value as no weather', () => {
    for (const value of [undefined, null, 'snow', 3, [], {}, { kind: 'hail' }, { kind: 4 }, { direction: 90 }]) expect(readSceneWeather(value)).toBeNull();
  });

  it('gives a number that is not one the start\'s, and brings one out of range into it', () => {
    expect(readSceneWeather({ kind: 'snow' })).toEqual({ kind: 'snow', ...WEATHER_START });
    expect(readSceneWeather({ kind: 'snow', direction: 'east', speed: Number.NaN, density: null })).toEqual({ kind: 'snow', ...WEATHER_START });
    expect(readSceneWeather({ kind: 'mist', direction: -90, speed: 4, density: -1 })).toEqual({ kind: 'mist', direction: 270, speed: 1, density: 0 });
    expect(readSceneWeather({ kind: 'mist', direction: 720, speed: 0, density: 1 })?.direction).toBe(0);
  });
});

describe('the scene file\'s weather', () => {
  it('survives a load and a save, and keeps the file\'s version', async () => {
    const weather = { kind: 'embers', direction: 30, speed: 0.4, density: 0.7 };
    const store = await load(sceneFile({ weather }));
    expect(store.getState().weather).toEqual(weather);
    const file = saved(store);
    expect(file.weather).toEqual(weather);
    expect(file.version).toBe(4);
  });

  it('a scene without weather has none, and its file stays without', async () => {
    const store = await load(sceneFile({}));
    expect(store.getState().weather).toBeNull();
    expect('weather' in saved(store)).toBe(false);
  });

  it('a file\'s broken weather loads as none', async () => {
    const store = await load(sceneFile({ weather: { kind: 'hail', density: 1 } }));
    expect(store.getState().weather).toBeNull();
  });

  it('setting the weather is saved and makes no undo step', async () => {
    const store = await load(sceneFile({}));
    const history = getHistoryStore(store)!;
    const before = history.getState().pastStates.length;
    store.getState().setSceneWeather({ kind: 'snow', direction: 90, speed: 2, density: 0.5 });
    expect(store.getState().weather).toEqual({ kind: 'snow', direction: 90, speed: 1, density: 0.5 });
    expect(history.getState().pastStates.length).toBe(before);
    // The history listens: a change of the grid is a step.
    store.getState().setGridVisible(false);
    expect(history.getState().pastStates.length).toBe(before + 1);
    expect(saved(store).weather).toEqual({ kind: 'snow', direction: 90, speed: 1, density: 0.5 });
    store.getState().setSceneWeather(null);
    expect('weather' in saved(store)).toBe(false);
  });
});
