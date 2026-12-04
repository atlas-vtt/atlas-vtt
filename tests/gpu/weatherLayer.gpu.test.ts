import type { WebGLRenderer } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SceneWeather } from '../../src/app/lighting/sceneWeather';
import { createTestRenderer } from '../../src/app/pixi/lighting/engine/__tests__/gpuTestUtils';
import { MOTION_LOOP } from '../../src/app/pixi/utils/mapMotion';
import { shoot, weatherStage, type WeatherStage } from './weatherHarness';

/**
 * How the weather layer plays: it moves along the wind and turns with it without a jump, holds in
 * pause, shows second 0 in poster mode, draws nothing and asks nothing without weather or with
 * none of it, and asks for frames only while it plays and its map is in view, at most at the
 * quality's rate.
 */

const SIZE = { width: 320, height: 200 };
const CELL = 50;
const CENTRE = { x: 2048, y: 2048 };

let renderer: WebGLRenderer;
beforeAll(async () => { renderer = await createTestRenderer(64); });
afterAll(() => renderer.destroy());

function picture(stage: WeatherStage, pixelsPerCell = 10): Uint8ClampedArray {
  stage.look(CENTRE, pixelsPerCell, SIZE);
  return shoot(renderer, stage, SIZE);
}

/** The weather's cover (alpha) of a picture. */
const cover = (pixels: Uint8ClampedArray): Float32Array => Float32Array.from({ length: pixels.length / 4 }, (_, i) => pixels[i * 4 + 3]! / 255);

/**
 * The shift (screen pixels) that lays `before` best onto `after` (least squared difference), within
 * `reach` either way: the way the pattern moved between the two.
 */
function shift(before: Float32Array, after: Float32Array, reach = 24): { x: number; y: number } {
  const { width, height } = SIZE;
  let best = { x: 0, y: 0, score: Infinity };
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      let score = 0;
      for (let y = reach; y < height - reach; y += 2) {
        for (let x = reach; x < width - reach; x += 2) score += (before[y * width + x]! - after[(y + dy) * width + x + dx]!) ** 2;
      }
      if (score < best.score) best = { x: dx, y: dy, score };
    }
  }
  return { x: best.x, y: best.y };
}

/** The angle between a shift and the way a wind of `direction` degrees blows, degrees. */
function offWind(moved: { x: number; y: number }, direction: number): number {
  const angle = (direction * Math.PI) / 180;
  const along = moved.x * Math.sin(angle) - moved.y * Math.cos(angle);
  return (Math.acos(along / Math.max(Math.hypot(moved.x, moved.y), 1e-9)) * 180) / Math.PI;
}

const sameAs = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => a.reduce((count, value, index) => count + (value === b[index] ? 0 : 1), 0);

describe('the weather layer', () => {
  it('moves its pattern along the wind, and turns with the wind without a jump', () => {
    const weather: SceneWeather = { kind: 'clouds', direction: 90, speed: 0.6, density: 0.6 };
    const stage = weatherStage(null, CELL, weather);
    stage.step(5);
    const east0 = cover(picture(stage));
    stage.step(1);
    const east1 = cover(picture(stage));
    const east = shift(east0, east1);
    expect(Math.hypot(east.x, east.y)).toBeGreaterThan(6);
    expect(offWind(east, 90)).toBeLessThan(30);
    // The wind turns to blow down the map: the picture at that moment is the one before.
    stage.setWeather({ ...weather, direction: 180 });
    const turned = picture(stage);
    stage.setWeather(weather);
    expect(sameAs(turned, picture(stage))).toBe(0);
    stage.setWeather({ ...weather, direction: 180 });
    const south0 = cover(picture(stage));
    stage.step(1);
    const south = shift(south0, cover(picture(stage)));
    expect(Math.hypot(south.x, south.y)).toBeGreaterThan(6);
    expect(offWind(south, 180)).toBeLessThan(30);
    stage.destroy();
  });

  it('carries falling snow along the wind', () => {
    const stage = weatherStage(null, CELL, { kind: 'snow', direction: 270, speed: 0.5, density: 0.9 });
    stage.step(3);
    const before = cover(picture(stage, 50));
    stage.step(0.2);
    const moved = shift(before, cover(picture(stage, 50)));
    expect(Math.hypot(moved.x, moved.y)).toBeGreaterThan(2);
    expect(offWind(moved, 270)).toBeLessThan(30);
    stage.destroy();
  });

  it.each(['snow', 'embers'] as const)('shows no seam in %s where its clock starts again', (kind) => {
    const stage = weatherStage(null, CELL, { kind, direction: 200, speed: 0.3, density: 0.9 });
    const apart = (a: Float32Array, b: Float32Array): number => a.reduce((sum, value, index) => sum + Math.abs(value - b[index]!), 0) / a.length;
    stage.step(MOTION_LOOP - 3);
    const long = cover(picture(stage, 50));
    stage.step(3 - 1 / 60);
    const before = cover(picture(stage, 50));
    // A frame on, over the end of the loop: the shader's clock is back at its start.
    stage.step(1 / 30);
    const after = cover(picture(stage, 50));
    stage.step(1 / 30);
    const next = cover(picture(stage, 50));
    // The frame over the wrap moves the picture as the next frame does, far less than three seconds do.
    expect(apart(after, next)).toBeGreaterThan(0);
    expect(apart(before, after)).toBeLessThan(apart(after, next) * 1.5);
    expect(apart(before, after)).toBeLessThan(apart(long, before) * 0.6);
    stage.destroy();
  }, 60_000);

  it('holds its picture in pause and shows second 0 in poster mode', () => {
    const weather: SceneWeather = { kind: 'snow', direction: 135, speed: 0.4, density: 0.7 };
    const fresh = weatherStage(null, CELL, weather);
    const secondZero = picture(fresh, 40);
    fresh.destroy();
    const stage = weatherStage(null, CELL, weather);
    stage.step(4);
    const playing = picture(stage, 40);
    expect(sameAs(playing, secondZero)).toBeGreaterThan(100);
    stage.layer.setMode('pause');
    stage.step(2);
    expect(sameAs(picture(stage, 40), playing)).toBe(0);
    stage.layer.setMode('poster');
    stage.step(2);
    expect(sameAs(picture(stage, 40), secondZero)).toBe(0);
    stage.destroy();
  });

  it('draws nothing and asks the ticker nothing without weather or with none of it', () => {
    const stage = weatherStage(null, CELL, null);
    expect([stage.layer.shown, stage.layer.playing]).toEqual([false, false]);
    expect(cover(picture(stage)).some((value) => value > 0)).toBe(false);
    stage.setWeather({ kind: 'rain', direction: 0, speed: 0.5, density: 0.5 });
    expect([stage.layer.shown, stage.layer.playing]).toEqual([true, true]);
    stage.setWeather({ kind: 'rain', direction: 0, speed: 0.5, density: 0 });
    expect([stage.layer.shown, stage.layer.playing]).toEqual([false, false]);
    expect(cover(picture(stage)).some((value) => value > 0)).toBe(false);
    stage.destroy();
  });

  it('asks for frames only while it plays and its map is in view, at most 30 a second', () => {
    let renders = 0;
    let seen = true;
    const stage = weatherStage(null, CELL, { kind: 'rain', direction: 45, speed: 0.5, density: 0.5 }, { inView: () => seen, onRender: () => { renders++; } });
    stage.step(0.5);
    renders = 0;
    stage.step(2);
    expect(renders).toBeGreaterThan(50);
    expect(renders).toBeLessThanOrEqual(61);
    seen = false;
    renders = 0;
    stage.step(1);
    expect(renders).toBe(0);
    seen = true;
    stage.layer.setMode('pause');
    renders = 0;
    stage.step(1);
    expect(renders).toBe(0);
    stage.destroy();
  });
});
