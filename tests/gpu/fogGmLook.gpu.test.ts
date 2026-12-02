import type { Sprite, WebGLRenderer } from 'pixi.js';
import { afterEach, describe, expect, it } from 'vitest';
import { GM_UNSEEN_STRENGTH } from '../../src/app/fog/gmHiddenLook';
import { DEFAULT_GM_FOG_OPACITY } from '../../src/app/fog/gmFogOpacity';
import { computeSight, SEES_ALL, type Sight } from '../../src/app/vision/sight';
import { LightingEngine } from '../../src/app/pixi/lighting/engine/LightingEngine';
import type { EngineLight } from '../../src/app/pixi/lighting/engine/types';
import { createTestRenderer, renderThroughEngine, type PixelReader } from '../../src/app/pixi/lighting/engine/__tests__/gpuTestUtils';
import type { FogOperation, FogRectangleFill } from '../../src/app/types/fogTypes';
import { fogScenes } from '../helpers/fogCoverageScene';
import { channelsApart as apart, gmHidden as hidden } from '../helpers/gmHiddenLook';

/**
 * The GM sees ground players cannot see in one look, whether manual fog hides it or no token sees
 * it: its colour mostly gone, darker and cooler, the map still readable; clear ground as it is.
 */
const MAP = 0x6699cc;
const hex = (rgb: readonly number[]): number => (rgb[0]! << 16) | (rgb[1]! << 8) | rgb[2]!;

const scenes = fogScenes();
/** A white lamp whose bright light covers the place the tests read. */
const LAMP: EngineLight = { key: 'lamp', x: 64, y: 64, bright: 200, dim: 300, flame: 10, color: [1, 1, 1], intensity: 1, animation: 'none' };
const COVER: FogRectangleFill = { id: 'cover', timestamp: 1, kind: 'fog', type: 'rectangle', x: 16, y: 16, width: 96, height: 96, isErasing: false };
const fog = (...ops: FogOperation[]): Record<string, FogOperation> => Object.fromEntries(ops.map((op) => [op.id, op]));
const pixel = (pixels: Uint8ClampedArray, x: number, y: number): number[] => Array.from(pixels.slice((y * 128 + x) * 4, (y * 128 + x) * 4 + 3));

async function manualFog(floor: number): Promise<Awaited<ReturnType<typeof scenes.scene>>> {
  const s = await scenes.scene(fog(COVER));
  // As the plugin's renderer: the look reads the picture beneath through the back buffer
  (s.app.renderer as WebGLRenderer).backBuffer.useBackBuffer = true;
  (s.viewport.children[0] as Sprite).tint = floor;
  s.showMapImage({ x: 0, y: 0, width: 128, height: 128 });
  return s;
}

describe('the GM\'s look of hidden ground', () => {
  const cleanup: (() => void)[] = [];
  afterEach(() => {
    while (cleanup.length) cleanup.pop()!();
  });

  /** The map lit by a lamp, with `sight`, in the GM's view. */
  async function lit(sight: Sight): Promise<PixelReader> {
    const renderer: WebGLRenderer = await createTestRenderer(128);
    cleanup.push(() => renderer.destroy());
    const engine = new LightingEngine(renderer);
    cleanup.push(() => engine.destroy());
    engine.setEnabled(true);
    engine.setMode('gm');
    engine.update({ bounds: { width: 1024, height: 1024 }, albedo: null, walls: [], lights: [LAMP], sight, sightRadius: 20, ambient: 0 });
    engine.flush();
    return renderThroughEngine(engine, renderer, { size: 128, scale: 1, x: 0, y: 0, tint: MAP });
  }

  it('greys, darkens and cools what manual fog hides, and leaves clear ground as it is', async () => {
    const floor = [0x66, 0x99, 0xcc];
    const s = await manualFog(MAP);
    const gm = s.rgba();
    expect(pixel(gm, 4, 4)).toEqual(floor);
    const shown = pixel(gm, 64, 64);
    expect(apart(shown, hidden(floor, DEFAULT_GM_FOG_OPACITY))).toBeLessThanOrEqual(1);
    // Readable, yet plainly another look: darker and with much less colour
    const chroma = (rgb: readonly number[]): number => Math.max(...rgb) - Math.min(...rgb);
    expect(chroma(shown)).toBeLessThan(chroma(floor) * 0.4);
    expect(Math.max(...shown)).toBeGreaterThan(40);
    expect(Math.max(...shown)).toBeLessThan(Math.max(...floor));
  });

  it('never reaches the players\' picture, nor the GM\'s fog at full opacity', async () => {
    const s = await manualFog(MAP);
    expect(pixel(s.rgba(s.fog.getPlayerViewLayers()), 64, 64)).toEqual([0, 0, 0]);
    s.peek(true);
    expect(pixel(s.rgba(), 64, 64)).toEqual([0, 0, 0]);
    s.peek(false);
    s.fog.setGmOpacity(1);
    expect(pixel(s.rgba(), 64, 64)).toEqual([0, 0, 0]);
  });

  it('marks what no token sees in a lit scene as manual fog marks what it hides', async () => {
    const seen = (await lit(SEES_ALL))(64, 64);
    const unseen = (await lit(computeSight([{ tokenId: 't', origin: { x: 900, y: 900 }, range: 100, senses: [] }], [])))(64, 64);
    // The composite's dither moves a channel by up to one step
    expect(apart(unseen, hidden(seen, GM_UNSEEN_STRENGTH))).toBeLessThanOrEqual(2);
    const s = await manualFog(hex(seen));
    expect(apart(pixel(s.rgba(), 64, 64), unseen)).toBeLessThanOrEqual(2);
  });
});
