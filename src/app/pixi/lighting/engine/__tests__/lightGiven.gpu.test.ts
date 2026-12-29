import { afterEach, describe, expect, it } from 'vitest';
import { lightGiven } from '../../../../lighting/lightGiven';
import { areaParts } from '../../../../vision/areaReach';
import { LightingWorld } from '../LightingWorld';
import type { EngineLight } from '../types';
import { createTestRenderer, readFloats } from './gpuTestUtils';

/** `lightGiven` says on the processor what the light map draws: tokens are shaped by it. */

const lit = (changes: Partial<EngineLight> = {}): EngineLight => ({ key: 'light', x: 512, y: 512, bright: 160, dim: 320, flame: 10, color: [1, 1, 1], intensity: 0.8, animation: 'none', ...changes });
const glow = [{ x: 440, y: 470 }, { x: 600, y: 470 }, { x: 600, y: 560 }, { x: 440, y: 560 }];
const LIGHTS: readonly (readonly [string, EngineLight])[] = [
  ['a torch', lit()],
  ['a light bright to its end', lit({ bright: 320 })],
  ['a light without a bright range', lit({ bright: 0 })],
  ['a beam with its own space', lit({ cone: { facing: 0.6, angle: 1.4, apex: 40 }, edge: 50 })],
  ['a beam bright in its core', lit({ cone: { facing: -2, angle: 1.8 }, edge: 40, inner: 0.9 })],
  ['lava', lit({ x: 520, y: 515, bright: 60, dim: 200, surface: glow, area: glow, parts: areaParts(glow, 200, [], { spacing: 8, clearance: 0 }) })],
];

describe('the light a light gives a point', () => {
  const cleanup: (() => void)[] = [];
  afterEach(() => {
    while (cleanup.length) cleanup.pop()!();
  });

  it.each(LIGHTS)('is what the light map shows of %s', async (_name, light) => {
    const renderer = await createTestRenderer(256);
    cleanup.push(() => renderer.destroy());
    const world = new LightingWorld(renderer, { width: 1024, height: 1024 });
    cleanup.push(() => world.destroy());
    world.update([], [light], null);
    const texels = readFloats(renderer, world.lightMap.texture);
    const width = world.lightMap.texture.source.pixelWidth;
    const step = 1024 / width;
    let widest = 0;
    let brightest = 0;
    for (let row = 2; row < width; row += 5) {
      for (let column = 2; column < width; column += 5) {
        const at = { x: (column + 0.5) * step, y: (row + 0.5) * step };
        const drawn = texels[(row * width + column) * 4]!;
        brightest = Math.max(brightest, drawn);
        widest = Math.max(widest, Math.abs(drawn - lightGiven(light, at)));
      }
    }
    expect(brightest).toBeGreaterThan(0.5);
    // On the shore of what glows the rule counts from points along it, a little further off than the shore itself.
    expect(widest).toBeLessThan(brightest * (light.surface ? 0.09 : 0.03));
  });
});
