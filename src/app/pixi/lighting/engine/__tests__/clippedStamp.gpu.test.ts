import { expect, it } from 'vitest';
import { exploredShapes } from '../../../../vision/exploredShapes';
import { computeSight, lightReach } from '../../../../vision/sight';
import { clippedStamp } from '../../StampScratch';
import { ExploredTexture } from '../../ExploredTexture';
import { createTestRenderer, readRgba } from './gpuTestUtils';

it('skips distant reflection unions while stamping the same texels as all lights', async () => {
  const renderer = await createTestRenderer(256);
  const memory = new ExploredTexture(renderer, { width: 1024, height: 512 });
  try {
    const sight = computeSight([{ tokenId: 'viewer', origin: { x: 470, y: 200 }, range: 120, senses: [] }], []);
    const lights = [430, 620, 740, 877].map((x) => {
      const beam = lightReach({ x, y: 200 }, 25, []);
      const part = lightReach({ x: x - 30, y: 200 }, 22, []);
      return { ...beam, reflection: [{ origin: part.origin, polygon: part.polygon, reach: 22, strength: 1 }] };
    });
    const shapes = exploredShapes(sight, { ambient: 0 }, lights)!;
    const stamp = clippedStamp(shapes, 1);
    expect(stamp.polygons).toContain(lights[1]!.polygon);
    expect(stamp.polygons).not.toContain(lights[2]!.polygon);
    memory.add(shapes);
    const actual = readRgba(renderer, memory.texture);
    memory.clear();
    memory.add({ ...shapes });
    const full = readRgba(renderer, memory.texture);
    expect(actual[(200 * 1024 + 582) * 4]).toBe(255);
    expect(actual.every((value, i) => value === full[i])).toBe(true);
  } finally {
    memory.destroy();
    renderer.destroy();
  }
});
