import { describe, expect, it } from 'vitest';
import { strokePath } from '../../src/cutOut/work/strokePath';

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

  it('stays the one point of a click', () => {
    expect(strokePath([7, 8], 3, [200, 200])).toEqual([7, 8]);
  });
});
