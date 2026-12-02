import { describe, expect, it } from 'vitest';
import { levelFor } from '../../../src/app/pixi/mosaicCanvas/levelOfDetail';
import { pyramidOf, type Pyramid } from '../../../src/app/pixi/mosaicCanvas/pyramid';

/** The rule before levels were held at their edge: the finest level whose texels cover at least half a screen pixel. */
function baseLevelFor(pyramid: Pyramid, worldPerScreenPixel: number, finest = 0): number {
  const last = pyramid.levels.length - 1;
  const floor = Math.min(last, Math.max(0, finest));
  if (!(worldPerScreenPixel > 0)) return floor;
  const decodedScale = pyramid.levels[0]?.scale ?? 1;
  const level = Math.ceil(Math.log2((0.5 * worldPerScreenPixel) / decodedScale) - 1e-9);
  return Math.min(last, Math.max(floor, level));
}

const pyramids: Array<[string, Pyramid, number]> = [
  ['a square map', pyramidOf(16384, 16384), 0],
  ['a wide map', pyramidOf(16383, 8800), 0],
  ['a map decoded at half its size', pyramidOf(17000, 12746, 2), 0],
  ['a source that serves no finer than level 2', pyramidOf(16384, 16384), 2],
];

/** Zooms (world units a screen pixel) from far out to far in, 3 % apart, and back. */
const inward = Array.from({ length: 260 }, (_, i) => 64 * 0.97 ** i);
const outward = [...inward].reverse();

describe('a resting map is never drawn from a coarser level than the half-pixel rule picks', () => {
  it('picks the base\'s level at a resting zoom, fresh and after zooming in from the coarsest level', () => {
    const pyramid = pyramidOf(16384, 16384);
    for (const worldPerScreenPixel of [1, 1.3, 1.5, 1.7, 1.8, 1.95, 2.5, 3.5]) {
      let current: number | undefined;
      for (let w = 16; w >= worldPerScreenPixel; w /= 1.05) current = levelFor(pyramid, w, 0, current);
      current = levelFor(pyramid, worldPerScreenPixel, 0, current);
      const base = baseLevelFor(pyramid, worldPerScreenPixel);
      expect(levelFor(pyramid, worldPerScreenPixel), `fresh at ${worldPerScreenPixel}`).toBe(base);
      expect(current, `zoomed in to ${worldPerScreenPixel}`).toBe(base);
    }
  });

  it.each(pyramids)('picks exactly the base\'s level for a fresh view of %s', (_name, pyramid, finest) => {
    for (const worldPerScreenPixel of inward) {
      expect(levelFor(pyramid, worldPerScreenPixel, finest)).toBe(baseLevelFor(pyramid, worldPerScreenPixel, finest));
    }
  });

  it.each(pyramids)('holds a level no coarser than the base\'s, zooming in and out over %s', (_name, pyramid, finest) => {
    let current: number | undefined;
    let held = 0;
    for (const worldPerScreenPixel of [...inward, ...outward, ...inward]) {
      current = levelFor(pyramid, worldPerScreenPixel, finest, current);
      const base = baseLevelFor(pyramid, worldPerScreenPixel, finest);
      expect(current, `at ${worldPerScreenPixel}`).toBeLessThanOrEqual(base);
      if (current < base) held++;
    }
    // Zooming out, each level is kept a little past where the base gave it up.
    expect(held).toBeGreaterThan(0);
  });

  it('takes the finer level, zooming in, exactly where the base does', () => {
    const pyramid = pyramidOf(16384, 16384);
    let current: number | undefined;
    for (const worldPerScreenPixel of inward) {
      current = levelFor(pyramid, worldPerScreenPixel, 0, current);
      expect(current).toBe(baseLevelFor(pyramid, worldPerScreenPixel));
    }
  });

  it('stays on one level while a zoom wobbles 10 % about a level\'s edge', () => {
    const pyramid = pyramidOf(16384, 16384);
    // Level 0 gives way to level 1 at 2 world units a screen pixel; the view comes from level 0.
    let current = levelFor(pyramid, 1.8);
    const seen = new Set<number>();
    for (let step = 0; step < 40; step++) {
      current = levelFor(pyramid, 2 * (step % 2 === 0 ? 1.1 : 1 / 1.1), 0, current);
      seen.add(current);
    }
    expect([...seen]).toEqual([0]);
  });
});
