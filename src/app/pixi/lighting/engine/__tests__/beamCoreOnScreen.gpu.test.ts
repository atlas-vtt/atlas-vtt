import { afterEach, describe, expect, it } from 'vitest';
import { LIGHTING_QUALITY, type LightingQuality } from '../../../../lighting/lightingQuality';
import type { UnitScale } from '../../../../lighting/lightingUnits';
import type { LightEmission } from '../../../../types/lightingTypes';
import { engineLight } from '../../../../vision/lightSources';
import { SEES_ALL } from '../../../../vision/sight';
import { LightingEngine } from '../LightingEngine';
import type { EngineScene } from '../types';
import { createTestRenderer, renderThroughEngine, type PixelReader } from './gpuTestUtils';

const SIZE = 512;
const MAP = 1024;
const camera = { size: SIZE, scale: SIZE / MAP, x: 0, y: 0, tint: 0x8a857c };
/** 5 ft cells of 50 px: the torch below is bright out to 400 px. */
const SCALE: UnitScale = { unitDistance: 5, cellSize: 50 };
const DEGREE = Math.PI / 180;
/** A torch as a GM places one, bright to its end, turned into a beam 40° wide that shines left. */
const TORCH: LightEmission = { bright: 40, dim: 40, color: '#ff9a3c', intensity: 1, animation: 'none', sourceRadius: 2, kind: 'torch', angle: 40 };
const AT = { x: 520, y: 512 };
/** Where the floor is measured: this far from the light, well inside its reach. */
const DISTANCE = 250;
const luminance = ([r, g, b]: readonly number[]): number => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;

describe('a beam\'s Core on screen, through the composite, in a dark room', () => {
  const cleanup: (() => void)[] = [];
  afterEach(() => {
    while (cleanup.length) cleanup.pop()!();
  });

  /** The floor's brightness (sRGB grey levels) `degrees` off the beam's axis, for a beam with `innerAngle`. */
  async function across(quality: LightingQuality, mode: 'player' | 'gm', innerAngle: number | undefined): Promise<(degrees: number) => number> {
    const renderer = await createTestRenderer(SIZE);
    cleanup.push(() => renderer.destroy());
    const engine = new LightingEngine(renderer, quality);
    cleanup.push(() => engine.destroy());
    engine.setEnabled(true);
    engine.setMode(mode);
    const emission = { ...TORCH, ...(innerAngle !== undefined && { innerAngle }) };
    const light = engineLight({ key: 'light:beam', ...AT, rotation: 270, emission }, SCALE);
    const scene: EngineScene = { bounds: { width: MAP, height: MAP }, albedo: null, walls: [], lights: [light], sight: SEES_ALL, sightRadius: 20, ambient: 0, cellSize: SCALE.cellSize };
    engine.update(scene);
    engine.flush();
    const read: PixelReader = renderThroughEngine(engine, renderer, camera);
    return (degrees) => {
      const x = AT.x - Math.cos(degrees * DEGREE) * DISTANCE;
      const y = AT.y - Math.sin(degrees * DEGREE) * DISTANCE;
      return luminance(read(Math.round(x * camera.scale), Math.round(y * camera.scale)));
    };
  }

  const TIERS = Object.entries(LIGHTING_QUALITY) as [string, LightingQuality][];
  const SAMPLES = [0, 3, 6, 9, 12, 14, 16, 18, 19.5];

  for (const [tier, quality] of TIERS) {
    for (const mode of ['player', 'gm'] as const) {
      it(`${tier}, ${mode}: Core 0 is clearly dimmer near the sides than on the axis, and the plain beam is not`, async () => {
        const plain = await across(quality, mode, undefined);
        const cored = await across(quality, mode, 0);
        expect(plain(10) / plain(0)).toBeGreaterThan(0.97);
        // Measured 0.56 to 0.62 across the tiers and views; the GM's floor holds the GM's a little higher.
        expect(cored(10) / cored(0)).toBeLessThan(mode === 'player' ? 0.65 : 0.7);
        // Two thirds of the way to the side, of what the light adds to the unlit floor (outside the beam; the GM's floor), under half of the plain beam's.
        const unlit = plain(30);
        expect(cored(14) - unlit).toBeLessThan(0.45 * (plain(14) - unlit));
        expect(Math.abs(cored(0) - plain(0))).toBeLessThanOrEqual(2);
      });

      it(`${tier}, ${mode}: Core at half the beam is full up to the half and falls after it`, async () => {
        const plain = await across(quality, mode, undefined);
        const half = await across(quality, mode, 20);
        for (const degrees of [0, 5, 9]) expect(Math.abs(half(degrees) - plain(degrees))).toBeLessThanOrEqual(2);
        expect(half(14)).toBeLessThan(0.82 * plain(14));
        expect(half(17)).toBeLessThan(half(14) - 15);
      });

      it(`${tier}, ${mode}: Core as wide as the beam draws today's pixels`, async () => {
        const plain = await across(quality, mode, undefined);
        const full = await across(quality, mode, 40);
        expect(SAMPLES.map(full)).toEqual(SAMPLES.map(plain));
      });
    }

    it(`${tier}: the GM sees the Core move as plainly as a player`, async () => {
      const drop = async (mode: 'player' | 'gm'): Promise<number> => {
        const plain = await across(quality, mode, undefined);
        const cored = await across(quality, mode, 0);
        return plain(12) - cored(12);
      };
      const players = await drop('player');
      expect(players).toBeGreaterThan(40);
      expect(await drop('gm')).toBeGreaterThan(0.75 * players);
    });
  }
});
