import { RenderTexture, Sprite, Ticker } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openLitView, type LitView } from '../helpers/litView';
import { captureWithLayerVisibility } from '../helpers/layerCapture';
import { paintedForest, savePng, type Ground } from './weatherHarness';
import { WeatherLayer } from '../../src/app/pixi/weather/WeatherLayer';
import { WEATHER_KINDS, type WeatherKind } from '../../src/app/lighting/sceneWeather';
import type { TokenEntity } from '../../src/app/types';

vi.mock('events', async () => import('eventemitter3'));

/**
 * Each kind of weather over a generated Forest under the real lighting: by day as the GM sees it,
 * and at night as the players see it, two of them with torches in a clearing. Every kind changes
 * both pictures, at the whole map, a room and a few cells. With `VITE_WEATHER_SHOTS=1` the
 * pictures go to `out/weather/scenes/`, and three of snow by day a third of a second apart.
 */

const PANE = { width: 960, height: 600 };
const CELL = 70;
const SAVE = import.meta.env.VITE_WEATHER_SHOTS === '1';

interface Scene {
  view: LitView;
  weather: WeatherLayer;
  step(seconds: number): void;
}

let ground: Ground;
const scenes = new Map<string, Scene>();

function token(id: string, x: number, y: number): TokenEntity {
  return { id, kind: 'token', imagePath: '', x, y, size: 1, layer: 0, rotation: 0, isHidden: false, vision: { enabled: true, range: 60 } } as TokenEntity;
}

async function scene(night: boolean): Promise<Scene> {
  const view = await openLitView({ pane: PANE, map: Math.max(ground.width, ground.height) });
  view.viewport.children[0]!.visible = false;
  const map = new Sprite(ground.texture);
  map.zIndex = -2;
  view.viewport.addChildAt(map, 0);
  const { store } = view;
  store.getState().setGrid({ ...store.getState().grid!, size: CELL });
  store.getState().setSceneLighting({ enabled: true, ambient: night ? 0.12 : 1 });
  const centre = { x: ground.width / 2, y: ground.height / 2 };
  if (night) {
    store.setState((s) => ({ objects: { ...s.objects, tokens: { ada: token('ada', centre.x - 150, centre.y), bo: token('bo', centre.x + 80, centre.y + 60) } } }));
    const torch = { bright: 15, dim: 30, color: '#ffb46a', intensity: 1, animation: 'none' as const };
    store.getState().addObject('lights', { x: centre.x - 130, y: centre.y - 20, emission: torch });
    store.getState().addObject('lights', { x: centre.x + 500, y: centre.y - 300, emission: torch });
  }
  const ticker = new Ticker();
  ticker.autoStart = false;
  let now = 1000;
  const weather = new WeatherLayer({ store, ticker, drawable: true, inView: () => true, requestRender: () => undefined, now: () => now, fps: () => 30, detail: () => 2 });
  weather.cover({ worldRect: { x: 0, y: 0, width: ground.width, height: ground.height }, onChange: () => () => undefined });
  view.viewport.addChild(weather.container);
  weather.setMode('play');
  view.displayFrames(20);
  return { view, weather, step: (seconds) => { for (let i = 0; i < seconds * 60; i++) ticker.update(now += 1000 / 60); } };
}

/** The picture at `pixelsPerCell` around the middle of the map: the GM's by day, the players' at night. */
function picture({ view }: Scene, night: boolean, pixelsPerCell: number): Uint8ClampedArray {
  const { app, viewport, controller } = view;
  viewport.setZoom(pixelsPerCell / CELL, true);
  viewport.moveCenter(ground.width / 2, ground.height / 2);
  view.displayFrames(3);
  const target = RenderTexture.create({ ...PANE, antialias: false });
  let pixels = new Uint8ClampedArray();
  captureWithLayerVisibility(night ? controller.playerLayers() : [], () => undefined, () => {
    app.renderer.render({ container: app.stage, target, clear: true, clearColor: [0, 0, 0, 1] });
    pixels = app.renderer.extract.pixels({ target }).pixels;
  });
  target.destroy(true);
  return pixels;
}

const changed = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => a.reduce((count, value, index) => count + (index % 4 !== 3 && value !== b[index] ? 1 : 0), 0);

beforeAll(async () => {
  ground = await paintedForest('parchment', CELL);
  scenes.set('day', await scene(false));
  scenes.set('night', await scene(true));
});
afterAll(() => { for (const { weather, view } of scenes.values()) { weather.destroy(); view.dispose(); } });

describe('weather over a lit forest by day and at night', () => {
  it.each(WEATHER_KINDS)('%s shows by day and at night at every zoom', async (kind: WeatherKind) => {
    for (const [name, current] of scenes) {
      const night = name === 'night';
      const zooms: [string, number][] = [['map', Math.min(PANE.width / ground.width, PANE.height / ground.height) * CELL], ['room', 60], ['cells', 200]];
      for (const [zoom, pixelsPerCell] of zooms) {
        current.view.store.getState().setSceneWeather(null);
        const bare = picture(current, night, pixelsPerCell);
        current.view.store.getState().setSceneWeather({ kind, direction: 120, speed: 0.4, density: 0.6 });
        current.step(3);
        const pixels = picture(current, night, pixelsPerCell);
        expect(changed(bare, pixels), `${kind}, ${name}, ${zoom}`).toBeGreaterThan(200);
        if (SAVE) await savePng(pixels, PANE, `scenes/${kind}-${name}-${zoom}`);
      }
    }
  });

  it('moves on between frames a third of a second apart', async () => {
    const day = scenes.get('day')!;
    day.view.store.getState().setSceneWeather({ kind: 'snow', direction: 120, speed: 0.5, density: 0.7 });
    day.step(3);
    const frames = [0, 1, 2].map((frame) => {
      if (frame > 0) day.step(1 / 3);
      return picture(day, false, 60);
    });
    expect(changed(frames[0]!, frames[1]!)).toBeGreaterThan(200);
    expect(changed(frames[1]!, frames[2]!)).toBeGreaterThan(200);
    if (SAVE) for (const [frame, pixels] of frames.entries()) await savePng(pixels, PANE, `scenes/snow-day-room-frame${frame}`);
  });
});
