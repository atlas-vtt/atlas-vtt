import { describe, expect, it } from 'vitest';
import type { Mask } from '../../../src/cutOut/cutOut';
import { tokenSquare } from '../../../src/cutOut/figure/tokenSquare';
import type { Rect } from '../../../src/geometry/rect';

const SIZE = 400;
const PAGE: Rect = [0, 0, SIZE, SIZE];
const drawn = (...parts: readonly Rect[]): Mask => ({
  width: SIZE, height: SIZE,
  data: Uint8Array.from({ length: SIZE * SIZE }, (_, i) => (parts.some(([x0, y0, x1, y1]) => i % SIZE >= x0 && i % SIZE < x1 && Math.floor(i / SIZE) >= y0 && Math.floor(i / SIZE) < y1) ? 255 : 0)),
});
const of = (mask: Mask, page = PAGE): { x: number; y: number; side: number } => {
  const [x0, y0, x1] = tokenSquare(mask, page)!;
  return { x: x0, y: y0, side: x1 - x0 };
};

describe('the square of a figure for its token', () => {
  it('holds a compact figure whole, in the middle with a little air', () => {
    const { x, y, side } = of(drawn([100, 120, 280, 280]));
    expect(side).toBeGreaterThan(180);
    expect(side).toBeLessThan(200);
    expect([x + side / 2, y + side / 2].map(Math.round)).toEqual([190, 200]);
  });

  it('holds head and shoulders of a standing figure, and leaves its feet within the token\'s reach', () => {
    const { x, y, side } = of(drawn([170, 40, 230, 100], [140, 100, 260, 220], [150, 220, 180, 360]));
    expect(y).toBeLessThan(40);
    expect(y).toBeGreaterThan(15);
    expect(side).toBeGreaterThan(140);
    expect(side).toBeLessThan(200);
    expect(360 - y).toBeLessThan(side * 2.4);
    expect(Math.abs(x + side / 2 - 200)).toBeLessThan(12);
  });

  it('is not widened by a spear, nor drawn aside by a whip', () => {
    const body: Rect = [150, 150, 250, 260];
    expect(of(drawn(body, [198, 60, 200, 150])).side).toBeLessThan(140);
    const { x, side } = of(drawn(body, [250, 170, 330, 180]));
    expect(x + side / 2).toBeLessThan(232);
  });

  it('stays on the page, and holds nothing of an empty mask', () => {
    const { x, y, side } = of(drawn([0, 10, 120, 130]));
    expect([x, y >= 0, side > 120]).toEqual([0, true, true]);
    expect(tokenSquare(drawn(), PAGE)).toBeNull();
  });
});
