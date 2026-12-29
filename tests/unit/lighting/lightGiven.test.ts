import { describe, expect, it } from 'vitest';
import { lightGiven } from '../../../src/app/lighting/lightGiven';
import { LIGHT_LEVELS } from '../../../src/app/lighting/lightingConstants';
import { areaParts } from '../../../src/app/vision/areaReach';
import type { EngineLight } from '../../../src/app/pixi/lighting/engine/types';

const light = (changes: Partial<EngineLight> = {}): EngineLight => ({ key: 'l', x: 0, y: 0, bright: 200, dim: 400, flame: 10, color: [1, 1, 1], intensity: 1, animation: 'none', ...changes });
const away = (x: number, changes?: Partial<EngineLight>): number => lightGiven(light(changes), { x, y: 0 });

describe('how much light a light gives a point', () => {
  it('falls from its bright level to nothing at its dim radius', () => {
    expect(away(0)).toBeGreaterThan(LIGHT_LEVELS.bright);
    const falling = [0, 100, 200, 300, 399].map((x) => away(x));
    for (let i = 1; i < falling.length; i++) expect(falling[i]!).toBeLessThan(falling[i - 1]!);
    expect(falling.at(-1)).toBeLessThan(0.01);
    expect(away(400)).toBe(0);
    expect(away(100, { intensity: 0.5 })).toBeCloseTo(away(100) / 2, 6);
  });

  it('gives none past the area walls leave it', () => {
    const area = [{ x: -400, y: -400 }, { x: 150, y: -400 }, { x: 150, y: 400 }, { x: -400, y: 400 }];
    expect(away(140, { area })).toBe(away(140));
    expect(away(160, { area })).toBe(0);
  });

  it('counts from the shore of what glows', () => {
    const surface = [{ x: -100, y: -100 }, { x: 100, y: -100 }, { x: 100, y: 100 }, { x: -100, y: 100 }];
    const lava = { surface, area: surface, parts: areaParts(surface, 400, [], { spacing: 10, clearance: 0 }) };
    expect(away(50, lava)).toBeCloseTo(away(0), 6);
    expect(away(200, lava)).toBeCloseTo(away(100), 2);
    expect(away(510, lava)).toBe(0);
  });

  it('shines one way, with its own space around it', () => {
    const cone = { facing: 0, angle: Math.PI / 2, apex: 40 };
    expect(away(150, { cone })).toBeCloseTo(away(150), 6);
    expect(away(-150, { cone })).toBe(0);
    // Where the light map is coarse a narrow beam's edge is as wide as its texels.
    const narrow = light({ cone: { facing: 0, angle: 0.2 } });
    expect(lightGiven(narrow, { x: 60, y: 0 }, 16)).toBeLessThan(lightGiven(narrow, { x: 60, y: 0 }, 1) / 2);
    expect(away(-5, { cone })).toBeCloseTo(away(-5), 6);
  });
});
