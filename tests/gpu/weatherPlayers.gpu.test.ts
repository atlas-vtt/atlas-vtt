import { RenderTexture, Ticker } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openLitView, type LitView } from '../helpers/litView';
import { captureWithLayerVisibility } from '../helpers/layerCapture';
import { fogRectangle } from '../helpers/fogOperations';
import { playerFrameSource, playerWindow, viewOf } from '../helpers/playerFrameView';
import { viewAudience } from '../helpers/viewAudience';
import { FogOfWarRenderer } from '../../src/app/pixi/fog/FogOfWarRenderer';
import { WeatherLayer } from '../../src/app/pixi/weather/WeatherLayer';
import type { SceneWeather } from '../../src/app/lighting/sceneWeather';
import type { TokenEntity } from '../../src/app/types';
import { EventEmitter } from '../../src/app/utils/typedEmitter';

vi.mock('events', async () => import('eventemitter3'));

/**
 * The weather in the players' picture of a dark lit scene: it shows where they see or remember
 * the ground, never over ground they have not seen and never over the fog, both for what the
 * lighting lights (snow) and for what glows above it (embers). The player window shows it as
 * the players' picture does, since it is a layer of the map.
 */

const PANE = { width: 256, height: 256 };
const MAP = 256;
/** The fog the GM laid over part of what Ada sees. */
const FOG = { x: 20, y: 150, width: 50, height: 60 };

function token(id: string, x: number, y: number): TokenEntity {
  return { id, kind: 'token', imagePath: '', x, y, size: 1, layer: 0, rotation: 0, isHidden: false, vision: { enabled: true, range: 7 } } as TokenEntity;
}

interface Scene {
  view: LitView;
  weather: WeatherLayer;
  fog: FogOfWarRenderer;
  set(weather: SceneWeather | null): void;
}

const cleanup: (() => void)[] = [];
afterEach(() => { while (cleanup.length) cleanup.pop()!(); });

async function darkScene(): Promise<Scene> {
  const view = await openLitView({ pane: PANE, map: MAP });
  const { store, viewport, app } = view;
  store.getState().setGrid({ ...store.getState().grid!, size: 32 });
  store.getState().setSceneLighting({ enabled: true, ambient: 0.05 });
  store.setState((s) => ({ objects: { ...s.objects, tokens: { ada: token('ada', 60, 190) } } }));
  store.getState().addObject('lights', { x: 70, y: 170, emission: { bright: 2, dim: 4, color: '#ffc080', intensity: 1, animation: 'none' } });
  store.getState().addObject('walls', { type: 'solid', p1: { x: 150, y: 0 }, p2: { x: 150, y: 256 } });
  const fog = new FogOfWarRenderer(viewport, app, new EventEmitter(), store, () => null, viewAudience(store).audience);
  viewport.addChild(fog.getContainer());
  store.setState((s) => ({ objects: { ...s.objects, fog: { paint: fogRectangle(FOG) } } }));
  const ticker = new Ticker();
  ticker.autoStart = false;
  let now = 1000;
  const weather = new WeatherLayer({ store, ticker, drawable: true, inView: () => true, requestRender: () => undefined, now: () => now, fps: () => 30, detail: () => 2 });
  weather.cover({ worldRect: { x: 0, y: 0, width: MAP, height: MAP }, onChange: () => () => undefined });
  viewport.addChild(weather.container);
  weather.setMode('play');
  view.displayFrames(30);
  cleanup.push(() => { weather.destroy(); fog.destroy(); ticker.destroy(); view.dispose(); });
  return {
    view, weather, fog,
    set: (next) => {
      store.getState().setSceneWeather(next);
      for (let i = 0; i < 120; i++) ticker.update(now += 1000 / 60);
      view.displayFrames(2);
    },
  };
}

function playersPicture({ view, fog }: Scene): Uint8ClampedArray {
  const { app, controller } = view;
  const target = RenderTexture.create({ ...PANE, antialias: false });
  let pixels = new Uint8ClampedArray();
  captureWithLayerVisibility([...controller.playerLayers(), ...fog.getPlayerViewLayers()], () => undefined, () => {
    app.renderer.render({ container: app.stage, target, clear: true, clearColor: [0, 0, 0, 1] });
    pixels = app.renderer.extract.pixels({ target }).pixels;
  });
  target.destroy(true);
  return pixels;
}

const luma = (pixels: Uint8ClampedArray, i: number): number => 0.2126 * pixels[i]! + 0.7152 * pixels[i + 1]! + 0.0722 * pixels[i + 2]!;

/** Ground the players never saw: black in their picture, and so is everything within `reach` pixels (the edge of sight is soft). */
function unseenAt(pixels: Uint8ClampedArray, x: number, y: number, reach = 3): boolean {
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const sx = Math.min(PANE.width - 1, Math.max(0, x + dx));
      const sy = Math.min(PANE.height - 1, Math.max(0, y + dy));
      if (luma(pixels, (sy * PANE.width + sx) * 4) >= 1) return false;
    }
  }
  return true;
}
/** Under the fog, apart from the two pixels of its edge that are smoothed. */
const underFog = (x: number, y: number): boolean => x >= FOG.x + 2 && x < FOG.x + FOG.width - 2 && y >= FOG.y + 2 && y < FOG.y + FOG.height - 2;

/** Where the weather changed the players' picture: pixels on ground they see, on ground they never saw, and under the fog. */
function changes(without: Uint8ClampedArray, withWeather: Uint8ClampedArray): { seen: number; unseen: number; fogged: number } {
  const counts = { seen: 0, unseen: 0, fogged: 0 };
  for (let i = 0; i < without.length; i += 4) {
    if (without[i] === withWeather[i] && without[i + 1] === withWeather[i + 1] && without[i + 2] === withWeather[i + 2]) continue;
    const x = (i / 4) % PANE.width;
    const y = Math.floor(i / 4 / PANE.width);
    if (underFog(x, y)) counts.fogged++;
    else if (unseenAt(without, x, y)) counts.unseen++;
    else counts.seen++;
  }
  return counts;
}

describe('weather in the players\' picture', () => {
  it.each(['snow', 'embers'] as const)('%s shows only where the players see the ground, never on unseen ground or the fog', async (kind) => {
    const scene = await darkScene();
    const without = playersPicture(scene);
    let unseenGround = 0;
    for (let i = 0; i < without.length; i += 4) {
      const x = (i / 4) % PANE.width;
      const y = Math.floor(i / 4 / PANE.width);
      if (!underFog(x, y) && unseenAt(without, x, y)) unseenGround++;
    }
    expect(unseenGround).toBeGreaterThan(PANE.width * PANE.height * 0.3);
    scene.set({ kind, direction: 45, speed: 0.4, density: 1 });
    expect(scene.weather.shown).toBe(true);
    const counts = changes(without, playersPicture(scene));
    expect(counts.seen).toBeGreaterThan(15);
    expect(counts.unseen).toBe(0);
    expect(counts.fogged).toBe(0);
  });

  it('reaches the player window, which shows the players\' picture with the weather in it', async () => {
    const scene = await darkScene();
    const { app, viewport, controller } = scene.view;
    const { source, frames } = playerFrameSource({ renderer: app.renderer, stage: app.stage, ...viewOf(viewport, app.renderer), layers: () => [...controller.playerLayers(), ...scene.fog.getPlayerViewLayers()] });
    const players = playerWindow(source, { ...PANE, resolution: 1 });
    cleanup.push(() => { players.mirror.stop(); frames.destroy(); });
    players.frame();
    const without = players.pixels();
    scene.set({ kind: 'snow', direction: 45, speed: 0.4, density: 1 });
    players.frame();
    const counts = changes(without, players.pixels());
    expect(counts.seen).toBeGreaterThan(15);
    expect(counts.unseen).toBe(0);
    expect(counts.fogged).toBe(0);
  });
});
