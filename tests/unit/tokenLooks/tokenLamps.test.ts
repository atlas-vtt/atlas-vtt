import { describe, expect, it } from 'vitest';
import type { EngineLight } from '../../../src/app/pixi/lighting/engine/types';
import { DAYLIGHT, lightOn, SUN_FALL, type TokenLight } from '../../../src/app/pixi/token-renderer/look/depth/lamps';

const R = 50;

/** The circle of `radius` around (`x`, `y`), cut off at `right` as a wall there cuts a light's reach. */
const circle = (x: number, y: number, radius: number, right = Infinity): { x: number; y: number }[] =>
  Array.from({ length: 96 }, (_, i) => ({ x: Math.min(right, x + radius * Math.cos((i * Math.PI) / 48)), y: y + radius * Math.sin((i * Math.PI) / 48) }));

function torch(x: number, y: number, changes: Partial<EngineLight> = {}): EngineLight {
  const dim = changes.dim ?? 600;
  return { key: `${x},${y}`, x, y, bright: 300, dim, flame: 10, color: [1, 0.6, 0.2], intensity: 1, animation: 'none', area: circle(x, y, dim), ...changes };
}

const on = (lights: EngineLight[], x = 0, y = 0, ambient = 0.05): TokenLight => lightOn({ lights, ambientAt: () => ambient }, { x, y }, R);

describe('the light that shapes a token', () => {
  it('is daylight where no light reaches it', () => {
    expect(on([])).toBe(DAYLIGHT);
    expect(on([torch(700, 0)])).toBe(DAYLIGHT);
    expect(on([torch(200, 0, { darkness: true })])).toBe(DAYLIGHT);
    // A wall between: the light's area ends at 150, the token stands at 300.
    expect(on([torch(0, 0, { area: circle(0, 0, 600, 150) })], 300)).toBe(DAYLIGHT);
  });

  it('comes from where the light stands, shadows falling away from it', () => {
    const right = on([torch(200, 0)]);
    expect(right.lamps).toHaveLength(1);
    expect(right.lamps[0]).toMatchObject({ x: 4, y: 0 });
    expect(right.fall[0]).toBeLessThan(-0.8);
    expect(on([torch(-200, 0)]).fall[0]).toBeGreaterThan(0.8);
    expect(right.lamps[0]!.colour[0]).toBe(1);
    expect(right.lamps[0]!.colour[2]).toBeLessThan(right.lamps[0]!.colour[1]);
  });

  it('falls from above from the light the token carries, and evens out between two', () => {
    const carried = on([torch(0, 0)]);
    expect(Math.hypot(...carried.fall)).toBeLessThan(0.08);
    const between = on([torch(200, 0), torch(-200, 0)]);
    expect(Math.hypot(...between.fall)).toBeLessThan(0.08);
    expect(between.lamps.map(({ share }) => share)).toEqual([expect.closeTo(0.475, 1), expect.closeTo(0.475, 1)]);
  });

  it('gives way to daylight as the scene brightens', () => {
    const shares = [0, 0.3, 1].map((ambient) => on([torch(200, 0)], 0, 0, ambient).lamps[0]!.share);
    expect(shares[0]).toBeGreaterThan(0.95);
    expect(shares[1]).toBeLessThan(shares[0]!);
    expect(shares[2]).toBeLessThan(0.5);
  });

  it('comes from the nearest side of what glows', () => {
    const lava = torch(500, 0, { dim: 300, bright: 100, surface: [{ x: 200, y: -300 }, { x: 800, y: -300 }, { x: 800, y: 300 }, { x: 200, y: 300 }], area: circle(500, 0, 900) });
    expect(on([lava], 0, 100).lamps[0]).toMatchObject({ x: 4, y: 0 });
  });

  it('never jumps: past a wall\'s edge, into a light\'s reach, or as a third light overtakes the second', () => {
    const lights = [torch(0, 0, { area: circle(0, 0, 600, 260) }), torch(420, 500, { color: [0.2, 0.4, 1] }), torch(900, -100), torch(700, 420, { color: [0.3, 1, 0.3], dim: 500, bright: 100 })];
    /** What the shader adds up: the fall, and each light's hue by its share. */
    const seen = (light: TokenLight): number[] => {
      const hues = [0, 0, 0];
      const sides = [0, 0];
      for (const { share, colour, x, y } of light.lamps) {
        colour.forEach((channel, i) => { hues[i]! += channel * share; });
        const away = Math.hypot(x, y, 1);
        sides[0]! += (x / away) * share;
        sides[1]! += (y / away) * share;
      }
      return [light.sun, ...light.fall, ...hues, ...sides];
    };
    let before = seen(on(lights, -700, 60));
    let widest = 0;
    for (let x = -699; x < 1600; x++) {
      const now = seen(on(lights, x, 60));
      now.forEach((value, i) => { widest = Math.max(widest, Math.abs(value - before[i]!)); });
      before = now;
    }
    // A pixel of a drag, a fiftieth of the token's radius: too little a change to see.
    expect(widest).toBeLessThan(0.06);
    expect(SUN_FALL).toEqual([0.6, 0.8]);
  });
});
