import { Container, RenderTexture } from 'pixi.js';
import { expect, it } from 'vitest';
import type { SeenSpot } from '../../../../vision/perception';
import { computeVisibility } from '../../../../vision/visibility';
import { SightMeshes } from '../SightMeshes';
import { createTestRenderer, readRgba } from './gpuTestUtils';

function spot(x: number, y: number): SeenSpot {
  return { x, y, radius: 12, polygon: computeVisibility({ x, y }, 12, []) };
}

it('keeps stationary footprints and matches a fresh draw after overlapping, moving and dropping spots', async () => {
  const renderer = await createTestRenderer(256);
  const target = RenderTexture.create({ width: 256, height: 256 });
  const stage = new Container();
  const meshes = new SightMeshes();
  const still = Array.from({ length: 24 }, (_, i) => spot(20 + i % 6 * 35, 20 + Math.floor(i / 6) * 55));
  const draw = (view: SightMeshes, spots: SeenSpot[]): Uint8ClampedArray => {
    stage.addChild(view.view);
    view.drawSpots(spots);
    renderer.render({ container: stage, target, clear: true, clearColor: [0, 0, 0, 0] });
    stage.removeChild(view.view);
    return readRgba(renderer, target);
  };
  try {
    draw(meshes, [spot(230, 230), ...still]);
    const kept = meshes.view.children.slice(1);
    for (const spots of [[spot(23, 24), ...still], [...still.slice(0, 9), spot(235, 8)], [], still]) {
      const fresh = new SightMeshes();
      try {
        const actual = draw(meshes, spots);
        if (spots.includes(still[0]!)) expect(actual[(20 * 256 + 20) * 4]).toBe(255);
        expect(actual[(230 * 256 + 230) * 4]).toBe(0);
        const expected = draw(fresh, spots);
        expect(actual.every((value, i) => value === expected[i])).toBe(true);
        if (spots.length === 25) kept.forEach((mesh, i) => expect(meshes.view.children[i]).toBe(mesh));
      } finally {
        fresh.destroy();
      }
    }
  } finally {
    meshes.destroy();
    stage.destroy();
    target.destroy(true);
    renderer.destroy();
  }
});
