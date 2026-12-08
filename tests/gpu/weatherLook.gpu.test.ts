import type { WebGLRenderer } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WEATHER_KINDS, type SceneWeather, type WeatherKind } from '../../src/app/lighting/sceneWeather';
import { createTestRenderer } from '../../src/app/pixi/lighting/engine/__tests__/gpuTestUtils';
import { paintedForest, savePng, shoot, weatherStage, type Ground } from './weatherHarness';

/**
 * Each kind of weather over a generated Forest, at three zooms (the whole map, a room, a few cells)
 * and three densities. Every kind draws at every zoom, and more of it the denser it is. With
 * `VITE_WEATHER_SHOTS=1` a sheet per kind goes to `out/weather/` (columns: zoom; rows: density).
 */

const TILE = { width: 640, height: 400 };
const DENSITIES = [0.2, 0.5, 0.9];
const SAVE = import.meta.env.VITE_WEATHER_SHOTS === '1';

let renderer: WebGLRenderer;
let ground: Ground;
beforeAll(async () => {
  renderer = await createTestRenderer(64);
  ground = await paintedForest();
});
afterAll(() => renderer.destroy());

/** How much of the picture the weather changed: the mean change of a channel, 0 to 255. */
function change(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!);
  return sum / (a.length / 4) / 3;
}

describe('the look of each kind of weather', () => {
  it.each(WEATHER_KINDS)('%s draws at every zoom, more of it the denser it is', async (kind: WeatherKind) => {
    const centre = { x: ground.width * 0.5, y: ground.height * 0.5 };
    const zooms = [Math.min(TILE.width / ground.width, TILE.height / ground.height) * ground.cell, 60, 200];
    const sheet = new Uint8ClampedArray(TILE.width * 3 * TILE.height * 3 * 4);
    for (const [column, pixelsPerCell] of zooms.entries()) {
      const bare = weatherStage(ground, ground.cell, null);
      bare.look(centre, pixelsPerCell, TILE);
      const without = shoot(renderer, bare, TILE, [0, 0, 0, 1]);
      bare.destroy();
      const changes: number[] = [];
      for (const [row, density] of DENSITIES.entries()) {
        const weather: SceneWeather = { kind, direction: 120, speed: 0.4, density };
        const stage = weatherStage(ground, ground.cell, weather);
        stage.step(8);
        stage.look(centre, pixelsPerCell, TILE);
        const pixels = shoot(renderer, stage, TILE, [0, 0, 0, 1]);
        stage.destroy();
        changes.push(change(without, pixels));
        if (SAVE && density === 0.5) await savePng(pixels, TILE, `${kind}-${['map', 'room', 'cells'][column]}`);
        for (let y = 0; y < TILE.height; y++) {
          const from = y * TILE.width * 4;
          sheet.set(pixels.subarray(from, from + TILE.width * 4), ((row * TILE.height + y) * TILE.width * 3 + column * TILE.width) * 4);
        }
      }
      console.log(`[weather] ${kind} at ${pixelsPerCell.toFixed(0)} px a cell: ${changes.map((value) => value.toFixed(2)).join(' / ')}`);
      expect(changes[2], `${kind} at ${pixelsPerCell.toFixed(0)} px a cell`).toBeGreaterThan(0.15);
      expect(changes[2], `${kind} at ${pixelsPerCell.toFixed(0)} px a cell`).toBeGreaterThan(changes[0]!);
    }
    if (SAVE) await savePng(sheet, { width: TILE.width * 3, height: TILE.height * 3 }, `sheet-${kind}`);
  });
});
