import { describe, expect, it } from 'vitest';
import type { EngineLight } from '../../../src/app/pixi/lighting/engine/types';
import { reachOn } from '../../../src/app/pixi/token-renderer/look/depth/lampReach';
import { lightReach } from '../../../src/app/vision/lightReach';

/** A token of four squares of 70 pixels. */
const GARGANTUAN = 140;

function light(dim: number, bright: number, degrees?: number): EngineLight {
  const cone = degrees === undefined ? undefined : { facing: 0, angle: (degrees * Math.PI) / 180 };
  const { polygon } = lightReach({ x: 0, y: 0 }, dim, [], bright, cone ? { cone } : {});
  return { key: 'lamp', x: 0, y: 0, bright, dim, flame: 5, color: [1, 0.8, 0.4], intensity: 1, animation: 'none', ...(cone && { cone }), area: polygon };
}
const strength = (lamp: EngineLight, x: number, y: number): number => {
  const reach = reachOn(lamp, { x, y }, GARGANTUAN, 2);
  return reach ? reach.given * reach.within : 0;
};

describe('a light narrower than the token in it', () => {
  it.each([
    ['a thin beam', light(840, 420, 30), 150],
    ['a beam close to its lantern', light(840, 420, 60), 50],
    ['a candle under it', light(40, 20), 10],
  ])('shines on it: %s', (_, lamp, x) => {
    expect(strength(lamp, x, 0)).toBeGreaterThan(0.2);
  });

  it.each([
    ['across a thin beam', light(840, 420, 30), (i: number) => [150, i - 250]],
    // From beside the lantern on: at the lantern itself a beam has no width.
    ['along a thin beam', light(840, 420, 30), (i: number) => [i + 15, 0]],
    ['over a candle', light(40, 20), (i: number) => [i - 250, 7]],
  ] as const)('never jumps as the token moves %s', (_, lamp, at) => {
    let widest = 0;
    let before = strength(lamp, at(0)[0]!, at(0)[1]!);
    for (let i = 1; i < 500; i++) {
      const now = strength(lamp, at(i)[0]!, at(i)[1]!);
      widest = Math.max(widest, Math.abs(now - before));
      before = now;
    }
    expect(widest).toBeLessThan(0.06);
  });
});
