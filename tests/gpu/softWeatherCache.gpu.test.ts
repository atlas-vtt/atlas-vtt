import { Container, RenderTexture, Ticker, type WebGLRenderer } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SceneWeather } from '../../src/app/lighting/sceneWeather';
import type { GridState } from '../../src/app/types';
import { DEFAULT_SCENE_LIGHTING, type SceneLighting } from '../../src/app/types/lightingTypes';
import { createTestRenderer } from '../../src/app/pixi/lighting/engine/__tests__/gpuTestUtils';
import { WeatherLayer } from '../../src/app/pixi/weather/WeatherLayer';

const SIZE = { width: 320, height: 320 };
const CELL = 70;
const RECT = { x: 0, y: 0, width: 4096, height: 4096 };

let renderer: WebGLRenderer;
beforeAll(async () => { renderer = await createTestRenderer(SIZE.width, 1.6); });
afterAll(() => renderer.destroy());

function makeLayer(weather: SceneWeather, withCache: boolean): {
  world: Container;
  layer: WeatherLayer;
  beforeRender: () => void;
  step: (seconds: number) => void;
  destroy: () => void;
} {
  let state: { weather: SceneWeather | null; grid: GridState; lighting: SceneLighting } = {
    weather,
    grid: { size: CELL } as GridState,
    lighting: { ...DEFAULT_SCENE_LIGHTING, enabled: false },
  };
  let now = 1000;
  const ticker = new Ticker();
  ticker.autoStart = false;
  const world = new Container();
  let hook: () => void = () => undefined;
  const layer = new WeatherLayer({
    store: { getState: () => state, subscribe: () => () => undefined },
    ticker,
    drawable: true,
    inView: () => true,
    requestRender: () => undefined,
    now: () => now,
    fps: () => 30,
    detail: () => 2,
    ...(withCache ? {
      cache: {
        renderer,
        viewport: world,
        addBeforeRender: (next) => {
          hook = next;
          return () => { hook = () => undefined; };
        },
      },
    } : {}),
  });
  layer.cover({ worldRect: RECT, onChange: () => () => undefined });
  world.addChild(layer.container);
  layer.setMode('play');
  ticker.update(now);
  return {
    world,
    layer,
    beforeRender: () => hook(),
    step: (seconds) => {
      const end = now + seconds * 1000;
      while (now < end - 0.001) {
        now = Math.min(end, now + 1000 / 60);
        ticker.update(now);
      }
    },
    destroy: () => {
      layer.destroy();
      ticker.destroy();
      world.destroy({ children: true });
    },
  };
}

function captureCanvas(world: Container): Uint8ClampedArray {
  renderer.render({ container: world, clear: true, clearColor: [0, 0, 0, 0] });
  const gl = renderer.gl;
  const { pixelWidth: w, pixelHeight: h } = renderer.view.texture.source;
  const pixels = new Uint8ClampedArray(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  return pixels;
}

describe('SoftWeatherCache', () => {
  it.each(['mist', 'clouds'] as const)('%s matches the uncached render within 1 channel step and reuses the texture across unchanged frames', (kind) => {
    const weather: SceneWeather = { kind, direction: 120, speed: 0.4, density: 0.6 };
    const uncached = makeLayer(weather, false);
    const cached = makeLayer(weather, true);
    try {
      uncached.step(4);
      cached.step(4);
      for (const zoom of [0.35, 0.8, 1.5]) {
        uncached.world.scale.set(zoom);
        uncached.world.position.set(-400 * zoom, -300 * zoom);
        cached.world.scale.set(zoom);
        cached.world.position.set(-400 * zoom, -300 * zoom);

        const ref = captureCanvas(uncached.world);
        cached.beforeRender();
        const got = captureCanvas(cached.world);

        let maxDiff = 0;
        let sumDiff = 0;
        for (let i = 0; i < ref.length; i++) {
          const d = Math.abs(ref[i]! - got[i]!);
          if (d > maxDiff) maxDiff = d;
          sumDiff += d;
        }
        const meanDiff = sumDiff / ref.length;
        expect(maxDiff, `${kind} at zoom ${zoom}`).toBeLessThanOrEqual(2);
        expect(meanDiff, `${kind} at zoom ${zoom}`).toBeLessThan(0.15);
      }

      const renderSpy = vi.spyOn(renderer, 'render');
      // Same time and camera: beforeRender must not redraw the offscreen cache.
      cached.beforeRender();
      expect(renderSpy).toHaveBeenCalledTimes(0);

      // Moving the camera invalidates the cache and redraws it once.
      cached.world.position.x -= 20;
      cached.beforeRender();
      expect(renderSpy).toHaveBeenCalledTimes(1);
      cached.beforeRender();
      expect(renderSpy).toHaveBeenCalledTimes(1);
      renderSpy.mockRestore();

      // stillFor bumps the version, so an immediate render without beforeRender falls back to the live mesh.
      const restore = cached.layer.stillFor();
      try {
        const stillCached = captureCanvas(cached.world);
        const restoreRef = uncached.layer.stillFor();
        uncached.world.position.x -= 20;
        const stillRef = captureCanvas(uncached.world);
        restoreRef();
        expect(stillCached).toEqual(stillRef);
      } finally {
        restore();
      }

      // Rendering into a differently sized offscreen target falls back to the live mesh.
      const offTarget = RenderTexture.create({ width: 160, height: 100, antialias: false });
      try {
        cached.beforeRender();
        renderer.render({ container: cached.world, target: offTarget, clear: true, clearColor: [0, 0, 0, 0] });
        const fromCached = renderer.extract.pixels({ target: offTarget }).pixels;
        renderer.render({ container: uncached.world, target: offTarget, clear: true, clearColor: [0, 0, 0, 0] });
        const fromLive = renderer.extract.pixels({ target: offTarget }).pixels;
        expect(fromCached).toEqual(fromLive);
      } finally {
        offTarget.destroy(true);
      }

      // So does a target of as many pixels as the canvas, drawn at another resolution: the player window's of a wider view.
      const pixels = renderer.view.texture.source;
      const playerFrame = RenderTexture.create({ width: pixels.pixelWidth, height: pixels.pixelHeight, resolution: 1, antialias: false });
      try {
        const drawn = (world: Container): Uint8ClampedArray => {
          renderer.render({ container: world, target: playerFrame, clear: true, clearColor: [0, 0, 0, 0] });
          return renderer.extract.pixels({ target: playerFrame }).pixels;
        };
        cached.beforeRender();
        const [got, live] = [drawn(cached.world), drawn(uncached.world)];
        expect(got.reduce((most, value, i) => Math.max(most, Math.abs(value - live[i]!)), 0)).toBe(0);
      } finally {
        playerFrame.destroy(true);
      }
    } finally {
      uncached.destroy();
      cached.destroy();
    }
  });
});
