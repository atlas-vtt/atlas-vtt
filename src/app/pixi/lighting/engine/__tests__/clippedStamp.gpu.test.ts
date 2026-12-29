import { expect, it } from 'vitest';
import { exploredShapes } from '../../../../vision/exploredShapes';
import type { WallSegment } from '../../../../types/wallTypes';
import { LightReaches } from '../../../../vision/lightReaches';
import { computeSight, lightReach, type LightReach } from '../../../../vision/sight';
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
    // Spread, shapes no longer say which lights lie far off; new lists of parts are recorded as the first ones were.
    const anew = lights.map((light) => ({ ...light, reflection: [...light.reflection] }));
    memory.add({ ...exploredShapes(sight, { ambient: 0 }, anew)! });
    const full = readRgba(renderer, memory.texture);
    expect(actual[(200 * 1024 + 582) * 4]).toBe(255);
    expect(actual.every((value, i) => value === full[i])).toBe(true);
  } finally {
    memory.destroy();
    renderer.destroy();
  }
});

it('records a reflection part by part where the outlines joined of it record it, but for the rounding of their corners', async () => {
  const renderer = await createTestRenderer(256);
  const memory = new ExploredTexture(renderer, { width: 512, height: 512 });
  try {
    const walls = Object.freeze([[200, 120, 200, 260], [300, 200, 380, 330], [150, 330, 260, 360]].map(([x1, y1, x2, y2], i): WallSegment => Object.freeze({ id: `w${i}`, kind: 'wall', type: 'solid', p1: { x: x1!, y: y1! }, p2: { x: x2!, y: y2! } })));
    const [torch] = new LightReaches().sync([{ key: 'torch', x: 130, y: 200, bright: 200, dim: 400, flame: 20, color: [1, 1, 1], intensity: 1, animation: 'none' }], walls, { spacing: 17.5, clearance: 3 }, { spacing: 17.5, clearance: 3, reach: 210 });
    const sight = computeSight([{ tokenId: 'viewer', origin: { x: 330, y: 150 }, range: 500, senses: [] }], walls);
    const other: LightReach = { ...torch!, origin: { x: 130, y: 201 }, reflection: [] };
    const record = (settled: boolean): { polygons: number; texels: Uint8Array | Uint8ClampedArray } => {
      const shapes = exploredShapes(sight, { ambient: 0 }, [torch!, other])!;
      memory.clear();
      memory.add(shapes, 1, settled);
      return { polygons: clippedStamp(shapes, 1).polygons.length, texels: readRgba(renderer, memory.texture) };
    };
    const [parts, joined] = [record(false), record(true)];
    expect(parts.polygons).toBeGreaterThan(joined.polygons);
    let covered = 0;
    let most = 0;
    for (let i = 0; i < parts.texels.length; i += 4) {
      covered += parts.texels[i]! > 0 ? 1 : 0;
      most = Math.max(most, Math.abs(parts.texels[i]! - joined.texels[i]!));
    }
    expect(covered).toBeGreaterThan(10_000);
    expect(most).toBeLessThanOrEqual(128);
    let apart = 0;
    for (let i = 0; i < parts.texels.length; i += 4) if (Math.abs(parts.texels[i]! - joined.texels[i]!) > 32) apart++;
    expect(apart).toBeLessThan(covered * 0.002);
  } finally {
    memory.destroy();
    renderer.destroy();
  }
});
