import { afterAll, beforeAll, expect, it } from 'vitest';
import type { WebGLRenderer } from 'pixi.js';
import type { MeasurementSettings } from '../../../../grid/measurementFormat';
import { DEFAULT_LIGHTING_QUALITY } from '../../../../lighting/lightingQuality';
import { distToSeg, segOf } from '../../../../lighting/segments';
import { statueWalls } from '../../../../lighting/statueWalls';
import type { WallSegment } from '../../../../types/wallTypes';
import { SceneModelBuilder } from '../../../../vision/sceneModel';
import { LightingWorld } from '../LightingWorld';
import { createTestRenderer, readFloats } from './gpuTestUtils';

const MEASUREMENT: MeasurementSettings = { mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 90 };
const BOUNDS = { width: 800, height: 600 };
const RADIUS = 30;
const SMALL = 12;
/** The second stands in the shadow of the first, the third beside it, their shadows overlapping. */
const SPOTS = [[300, 300], [420, 300], [400, 380]] as const;

function thing(id: string, cx: number, cy: number, radius = RADIUS): WallSegment[] {
  const corners = Array.from({ length: 8 }, (_, i) => ({ x: cx + radius * Math.cos((i * Math.PI) / 4 + 0.2), y: cy + radius * Math.sin((i * Math.PI) / 4 + 0.2) }));
  return corners.map((p1, i) => ({ id: `${id}${i}`, kind: 'wall', type: 'solid', p1, p2: corners[(i + 1) % 8]! }));
}

const pillars = SPOTS.map(([x, y], i) => thing(`s${i}`, x, y));
const asStatue = (walls: WallSegment[]): WallSegment[] => {
  const changes = statueWalls(walls);
  return walls.map((wall) => ({ ...wall, ...changes.get(wall.id) }));
};
const statues = pillars.map(asStatue);

let renderer: WebGLRenderer;
beforeAll(async () => { renderer = await createTestRenderer(); });
afterAll(() => renderer.destroy());

/** The light map's red over the map, for a light at each of the `places`. */
function pictures(things: WallSegment[][], places: readonly (readonly [number, number])[]): { at: (x: number, y: number) => number }[] {
  const world = new LightingWorld(renderer, BOUNDS, DEFAULT_LIGHTING_QUALITY);
  const builder = new SceneModelBuilder({ clock: () => 0, reflectedLight: false });
  const walls = Object.fromEntries(things.flat().map((wall) => [wall.id, wall]));
  const shown = places.map(([x, y]) => {
    const { model } = builder.update({
      objects: { tokens: {}, walls, lights: { lamp: { id: 'lamp', kind: 'light', x, y, emission: { bright: 40, dim: 40, color: '#ffffff', intensity: 1, animation: 'none' } } }, lightZones: {} },
      lighting: { enabled: true, ambient: 0 },
      grid: { enabled: true, size: 70, offsetX: 0, offsetY: 0, opacity: 1 },
      heldTokens: {},
    }, BOUNDS, () => MEASUREMENT);
    world.update(model.walls, model.lights, null);
    world.flush();
    const texels = readFloats(renderer, world.lightMap.texture).slice();
    const { pixelWidth } = world.lightMap.texture.source;
    const texel = BOUNDS.width / pixelWidth;
    return { at: (px: number, py: number): number => texels[4 * (Math.floor(py / texel) * pixelWidth + Math.floor(px / texel))]! };
  });
  world.destroy();
  return shown;
}

it('casts the shadow of a solid thing wherever the light stands, so it moves with the light without a jump', () => {
  // Across the lines of several of the first one's walls.
  const places = Array.from({ length: 12 }, (_, i) => [180 + 2 * i, 230 + 6 * i] as const);
  const solid = pictures(pillars, places), lit = pictures(statues, places);
  let shadowed = 0;
  places.forEach((_, i) => {
    for (let y = 3; y < BOUNDS.height; y += 8) {
      for (let x = 3; x < BOUNDS.width; x += 8) {
        if (SPOTS.some(([cx, cy]) => Math.hypot(x - cx, y - cy) < RADIUS + 1)) continue;
        expect([x, y, lit[i]!.at(x, y)]).toEqual([x, y, solid[i]!.at(x, y)]);
        if (solid[i]!.at(x, y) === 0 && Math.hypot(x - places[i]![0], y - places[i]![1]) < 400) shadowed++;
      }
    }
  });
  expect(shadowed).toBeGreaterThan(1000);
});

it('is lit all through on the light\'s side, and dark where it stands in the shadow of another', () => {
  const [open] = pictures([], [[180, 300]]);
  const [picture] = pictures(statues, [[180, 300]]);
  const walls = statues.flat().map(segOf);
  let first = 0;
  for (let y = -RADIUS; y <= RADIUS; y += 3) {
    for (let x = -RADIUS; x <= RADIUS; x += 3) {
      // Clear of the walls, whose own strip the composite lights.
      if (Math.hypot(x, y) > RADIUS - 8 || walls.some((seg) => distToSeg(300 + x, 300 + y, seg) < 6)) continue;
      first++;
      expect(picture!.at(300 + x, 300 + y)).toBeGreaterThan(0.95 * open!.at(300 + x, 300 + y));
      if (Math.abs(y) < 12) expect(picture!.at(420 + x, 300 + y)).toBe(0);
    }
  }
  expect(first).toBeGreaterThan(50);
});

it('is lit within as the floor in front of it, half in another\'s shadow', () => {
  const [picture] = pictures(statues, [[180, 300]]);
  // The third one's upper part lies behind the first, its lower part does not.
  expect(picture!.at(388, 362)).toBeLessThan(0.3 * picture!.at(400, 396));
});

it('keeps the light of a lamp within it, and gives none to a wall that lies in between', () => {
  const [within] = pictures(statues, [[300, 300]]);
  expect(within!.at(310, 305)).toBeGreaterThan(0.1);
  expect(within!.at(360, 300)).toBe(0);
  const board: WallSegment = { id: 'board', kind: 'wall', type: 'solid', p1: { x: 262, y: 200 }, p2: { x: 262, y: 400 } };
  const [behind] = pictures([...statues, [board]], [[180, 300]]);
  expect(behind!.at(300, 300)).toBe(0);
});

it('is lit where it is so small that its corners lie as near as walls are sealed across', () => {
  const [picture] = pictures([asStatue(thing('small', 300, 300, SMALL))], [[180, 300]]);
  expect(picture!.at(301, 301)).toBeGreaterThan(0.1);
  expect(picture!.at(330, 300)).toBe(0);
});
