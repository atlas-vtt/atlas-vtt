import { describe, expect, it } from 'vitest';
import type { CutMark } from '../../src/cutOut/cutChoice';
import { strokePath, strokesOn } from '../../src/cutOut/work/strokePath';

describe('a stroke handed to the figure cutter', () => {
  it('has a point at least every half of its half width, and keeps those it was drawn through', () => {
    const path = strokePath([0, 0, 100, 0, 100, 30], 10, [200, 200]);
    const pairs = Array.from({ length: path.length / 2 }, (_, at) => [path[at * 2]!, path[at * 2 + 1]!] as const);
    const steps = pairs.slice(1).map(([x, y], at) => Math.hypot(x - pairs[at]![0], y - pairs[at]![1]));
    expect(Math.max(...steps)).toBeLessThanOrEqual(5);
    expect([pairs[0], pairs[20], pairs.at(-1)]).toEqual([[0, 0], [100, 0], [100, 30]]);
  });

  it('is no longer than its image, wherever a damaged draft sends it', () => {
    const path = strokePath([50, 50, 14_400, 50], 1, [200, 200]);
    expect(path.length).toBeLessThan(700);
    expect(path.at(-2)).toBe(202);
  });

  it('stays short where a small file sends it over the figure again and again, and still goes where it was drawn', () => {
    const points = Array.from({ length: 800 }, (_, at) => (at % 2 ? [512, 512] : [0, 0])).flat();
    const path = strokePath(points, 0.5, [512, 512]);
    expect(path.length).toBeLessThan(100_000);
    expect(path.slice(-2)).toEqual([512, 512]);
  });

  it('is bounded with all the others of its figure, and no later one changes it', () => {
    const wild: CutMark = { keep: true, radius: 0.1, points: Array.from({ length: 200 }, (_, at) => (at % 2 ? [100, 100] : [0, 0])).flat() };
    const place = { area: [0, 0, 100, 100], scale: 5 } as const;
    const all = strokesOn(Array.from({ length: 40 }, () => wild), place);
    expect(all.reduce((sum, { points }) => sum + points.length, 0)).toBeLessThan(200_000);
    expect(strokesOn([wild, wild], place)).toEqual(all.slice(0, 2));
    // A hand's strokes lose nothing to it.
    const hand: CutMark = { keep: false, radius: 3, points: [10, 10, 60, 10] };
    expect(strokesOn(Array.from({ length: 300 }, () => hand), place).at(-1)).toEqual({ keep: false, radius: 15, points: strokePath([50, 50, 300, 50], 15, [500, 500]) });
  });

  it('stays the one point of a click', () => {
    expect(strokePath([7, 8], 3, [200, 200])).toEqual([7, 8]);
  });
});
