import { afterEach, describe, expect, it } from 'vitest';
import { BEAM_SLIDER, innerShare } from '../../../../lighting/lightBeam';
import { LIGHT_LEVELS } from '../../../../lighting/lightingConstants';
import { LIGHTING_QUALITY } from '../../../../lighting/lightingQuality';
import { lightLevelAt } from '../../../../vision/lightLevels';
import { lightReach } from '../../../../vision/sight';
import { engineLight } from '../../../../vision/lightSources';
import { LightingWorld } from '../LightingWorld';
import { PolygonWorld } from '../PolygonWorld';
import type { EngineLight } from '../types';
import type { LightEmission } from '../../../../types/lightingTypes';
import { createTestRenderer, readFloats } from './gpuTestUtils';

const SCALE = { unitDistance: 5, cellSize: 70 };
const emission = { bright: 60, dim: 120, color: '#ffffff', intensity: 1, animation: 'none' as const, sourceRadius: 1 };
/** The bright and dim radii of the built-in lights, in feet, and a short light of 10 and 20 ft. */
const PRESET_RADII = [[0, 10], [5, 10], [10, 20], [15, 45], [20, 40], [20, 60], [30, 30], [40, 40], [30, 60], [60, 60], [60, 120]] as const;
/** Beam widths from the slider's narrowest to nearly all around, in degrees. */
const ANGLES = [BEAM_SLIDER.min, 20, 30, 45, 53, 60, 90, 120, 180, 270, 355];

/** The two pictures that draw beams: traced on the graphics device (High, Balanced), and from the rule's polygons (Saver). */
type Picture = 'traced' | 'polygons';

function worldOf(picture: Picture, renderer: Awaited<ReturnType<typeof createTestRenderer>>, side: number): LightingWorld | PolygonWorld {
  const bounds = { width: side, height: side };
  return picture === 'traced' ? new LightingWorld(renderer, bounds) : new PolygonWorld(renderer, bounds, LIGHTING_QUALITY.saver);
}

describe('how much a light lights that the rules do not count', () => {
  const cleanup: (() => void)[] = [];
  afterEach(() => {
    while (cleanup.length) cleanup.pop()!();
  });

  /**
   * The texels the light map lights to at least half the dim level where the rule counts nothing
   * as lit, as a share of the texels the rule counts: a token standing there is hidden on a
   * floor that looks lit. The light stands in the middle of a map just large enough for it.
   */
  async function uncounted(light: Partial<LightEmission> & { rotation?: number }, picture: Picture = 'traced'): Promise<number> {
    const { rotation, ...changes } = light;
    const lit = { ...emission, ...changes };
    const side = Math.ceil(((lit.dim * SCALE.cellSize) / SCALE.unitDistance) * 2.3) + 200;
    const renderer = await createTestRenderer(64);
    cleanup.push(() => renderer.destroy());
    const world = worldOf(picture, renderer, side);
    cleanup.push(() => world.destroy());
    const drawn = engineLight({ key: 'light', x: side / 2, y: side / 2, ...(rotation !== undefined && { rotation }), emission: lit }, SCALE);
    world.update([], [drawn], null);
    world.flush();
    const texels = readFloats(renderer, world.lightMap.texture);
    const width = world.lightMap.texture.source.pixelWidth;
    const reach = [lightReach({ x: drawn.x, y: drawn.y }, drawn.dim, [], drawn.bright, drawn)];
    let counted = 0;
    let stray = 0;
    for (let o = 0; o < texels.length; o += 4) {
      const point = { x: ((o / 4) % width + 0.5) * world.texel, y: (Math.floor(o / 4 / width) + 0.5) * world.texel };
      if (lightLevelAt(point, { ambient: 0 }, reach) !== 'dark') counted++;
      else if (texels[o]! >= LIGHT_LEVELS.dim / 2) stray++;
    }
    while (cleanup.length) cleanup.pop()!();
    return stray / counted;
  }

  it('is no larger a share for a beam than for a light that shines all around', async () => {
    const allAround = await uncounted({});
    const beam = await uncounted({ rotation: 90, angle: 53 });
    console.info(`uncounted lit area, share of the counted: all around ${(allAround * 100).toFixed(1)} %, bullseye beam ${(beam * 100).toFixed(1)} %`);
    // Since lights fade within their dim range and beams within their cone (2026-10-23): none.
    expect(allAround).toBeLessThan(0.01);
    expect(beam).toBeLessThanOrEqual(allAround);
  });

  it('stays under 1 % for every beam the slider makes of every built-in light, the narrowest and shortest too', { timeout: 600_000 }, async () => {
    const shares: { angle: number; bright: number; dim: number; share: number }[] = [];
    for (const [bright, dim] of PRESET_RADII) {
      for (const angle of ANGLES) shares.push({ angle, bright, dim, share: await uncounted({ bright, dim, angle, rotation: 35 }) });
    }
    const worst = [...shares].sort((a, b) => b.share - a.share).slice(0, 6);
    const named = (list: typeof shares): string => list.map(({ angle, bright, dim, share }) => `${angle}° ${bright}/${dim} ft ${(share * 100).toFixed(1)} %`).join(', ');
    console.info(`uncounted lit area of beams, worst: ${named(worst)}`);
    console.info(`uncounted lit area of beams, the review's cases: ${named(shares.filter(({ angle, dim }) => [15, 30, 53].includes(angle) && [20, 40, 120].includes(dim)))}`);
    expect(worst[0]!.share).toBeLessThan(0.01);
  });

  it.each(['traced', 'polygons'] as const)('lights nothing more outside a beam with an inner angle than outside the beam alone (%s picture)', async (picture) => {
    const beam = await uncounted({ angle: 53, rotation: 35 }, picture);
    for (const innerAngle of [0, 20]) expect(await uncounted({ angle: 53, innerAngle, rotation: 35 }, picture)).toBeLessThanOrEqual(beam);
  });
});

describe('a beam\'s inner angle in the light map', () => {
  const cleanup: (() => void)[] = [];
  afterEach(() => {
    while (cleanup.length) cleanup.pop()!();
  });

  const SIDE = 2400;
  const CENTRE = SIDE / 2;

  /** The light map of a 90° beam facing right from the middle of the map, with `innerAngle` where given. */
  async function drawn(picture: Picture, innerAngle?: number): Promise<{ at: (x: number, y: number) => number; texel: number }> {
    const renderer = await createTestRenderer(64);
    cleanup.push(() => renderer.destroy());
    const world = worldOf(picture, renderer, SIDE);
    cleanup.push(() => world.destroy());
    const lit = { ...emission, angle: 90, ...(innerAngle !== undefined && { innerAngle }) };
    world.update([], [engineLight({ key: 'beam', x: CENTRE, y: CENTRE, rotation: 90, emission: lit }, SCALE)], null);
    world.flush();
    const texels = readFloats(renderer, world.lightMap.texture);
    const width = world.lightMap.texture.source.pixelWidth;
    return { texel: world.texel, at: (x, y) => texels[(Math.floor(y / world.texel) * width + Math.floor(x / world.texel)) * 4]! };
  }

  /** The centres of texels `texel` wide in the beam's quarter turn, about every 3° off its axis, from a cell out to near its dim radius, with their angle off the axis. */
  function samples(texel: number): { x: number; y: number; offAxis: number }[] {
    const points = [];
    for (let d = 140; d <= 1400; d += 105) {
      for (let degrees = -45; degrees <= 45; degrees += 3) {
        const x = (Math.floor((CENTRE + Math.cos((degrees * Math.PI) / 180) * d) / texel) + 0.5) * texel;
        const y = (Math.floor((CENTRE + Math.sin((degrees * Math.PI) / 180) * d) / texel) + 0.5) * texel;
        points.push({ x, y, offAxis: Math.abs(Math.atan2(y - CENTRE, x - CENTRE)) });
      }
    }
    return points;
  }

  it.each(['traced', 'polygons'] as const)('draws a beam whose inner angle is its own exactly as one without, texel for texel (%s picture)', async (picture) => {
    const plain = await drawn(picture);
    const own = await drawn(picture, 90);
    let differ = 0;
    for (let y = CENTRE - 1500; y < CENTRE + 1500; y += plain.texel) for (let x = CENTRE; x < CENTRE + 1500; x += plain.texel) if (plain.at(x, y) !== own.at(x, y)) differ++;
    expect(differ).toBe(0);
  });

  it.each(['traced', 'polygons'] as const)('keeps full brightness within the inner angle and fades by the angle to the sides, never brighter than the beam alone (%s picture)', async (picture) => {
    const plain = await drawn(picture);
    const cored = await drawn(picture, 30);
    const half = Math.PI / 4;
    const inner = Math.PI / 12;
    let checked = 0;
    for (const { x, y, offAxis } of samples(plain.texel)) {
      const alone = plain.at(x, y);
      const share = cored.at(x, y);
      expect(share).toBeLessThanOrEqual(alone);
      if (offAxis < inner - 0.02) expect(share).toBe(alone);
      // Where the beam alone is at its full share, past its soft edge, the inner angle alone takes light away (`innerShare`).
      if (alone > 0.05 && offAxis < half - 0.2) {
        expect(share / alone).toBeCloseTo(innerShare(offAxis, half, inner), 2);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it.each(['traced', 'polygons'] as const)('fades from the axis on with an inner angle of 0 (%s picture)', async (picture) => {
    const plain = await drawn(picture);
    const axis = await drawn(picture, 0);
    const d = 700;
    const at = (degrees: number, map: typeof plain): number => map.at(CENTRE + Math.cos((degrees * Math.PI) / 180) * d, CENTRE + Math.sin((degrees * Math.PI) / 180) * d);
    expect(at(0, axis)).toBeCloseTo(at(0, plain), 2);
    const shares = [6, 12, 18, 24, 30].map((degrees) => at(degrees, axis) / at(degrees, plain));
    for (let i = 1; i < shares.length; i++) expect(shares[i]!).toBeLessThan(shares[i - 1]!);
    expect(shares[0]!).toBeLessThan(1);
  });
});
