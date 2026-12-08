import { describe, expect, it } from 'vitest';
import { tokenBounds } from '../../src/app/pixi/token-renderer/tokenSizing';
import { axialToPixel, createHexLayout } from '../../src/app/grid/hexGeometry';

describe('where a token lies', () => {
  it('spans 1, 3, 5 and 7 cells for sizes 1 to 4, inset by its ring on a 70 px grid', () => {
    // A 70 px cell less a 4 px ring on each side leaves 62 px per cell across.
    const radii = [1, 2, 3, 4].map((size) => tokenBounds({ x: 0, y: 0, size }, 70).radius);
    expect(radii).toEqual([31, 93, 155, 217]);
  });

  it('centres its box on the token', () => {
    expect(tokenBounds({ x: 300, y: 200, size: 2 }, 70)).toEqual({ box: { minX: 207, minY: 107, maxX: 393, maxY: 293 }, radius: 93 });
  });

  it('counts a token without a size as medium', () => {
    expect(tokenBounds({ x: 0, y: 0 }, 70).radius).toBe(31);
    expect(tokenBounds({ x: 0, y: 0, size: 0 }, 70).radius).toBe(31);
  });

  it('fits a hex grid: a medium token inside its cell, a size-2 token over the six cells around it and short of the next ring', () => {
    const layout = createHexLayout('hex-horizontal', 70, 0, 0);
    const centre = axialToPixel(layout, { q: 0, r: 0 });
    const reach = (q: number, r: number): number => {
      const at = axialToPixel(layout, { q, r });
      return Math.hypot(at.x - centre.x, at.y - centre.y);
    };
    expect(tokenBounds({ ...centre, size: 1 }, 70).radius).toBeLessThan(35);
    const { radius } = tokenBounds({ ...centre, size: 2 }, 70);
    expect(radius).toBeGreaterThan(reach(1, 0));
    expect(radius).toBeGreaterThan(reach(0, 1));
    expect(radius).toBeLessThan(reach(2, 0));
  });
});
