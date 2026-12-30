import { describe, expect, it } from 'vitest';
import type { Mask } from '../../src/cutOut/cutOut';
import { outlineBounds, outlinePath, simplified } from '../../src/tokens/figureOutline';

/** How much of each pixel is the figure, `of` its middle. */
function mask(width: number, height: number, of: (x: number, y: number) => number): Mask {
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = Math.max(0, Math.min(255, of(x + 0.5, y + 0.5)));
  return { width, height, data };
}

/** A disc with an edge one pixel soft. */
const disc = (cx: number, cy: number, radius: number) => (x: number, y: number): number => (radius - Math.hypot(x - cx, y - cy) + 0.5) * 255;

const lines = (path: string): [number, number][][] => path.split('Z').filter(Boolean).map((line) => [...line.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]));

describe('the outline of a figure', () => {
  it('runs along the figure\'s edge within a third of a pixel, in points of the page', () => {
    // 100 pixels over 200 points, from (50, 20) of the page: the disc's edge lies 60 points around (150, 120).
    const [line, ...more] = lines(outlinePath(mask(100, 100, disc(50, 50, 30)), [50, 20, 250, 220]));
    const off = (line ?? []).map(([x, y]) => Math.abs(Math.hypot(x - 150, y - 120) - 60));
    expect(more).toEqual([]);
    expect(line?.length).toBeGreaterThan(12);
    expect(Math.max(...off)).toBeLessThan(0.67);
  });

  it('goes around a hole and a second part too, and leaves specks out', () => {
    const ring = (x: number, y: number): number => Math.min(disc(40, 40, 30)(x, y), 255 - disc(40, 40, 12)(x, y));
    const path = outlinePath(mask(140, 80, (x, y) => Math.max(ring(x, y), disc(110, 40, 15)(x, y), x > 80 && x < 81 && y > 5 && y < 6 ? 255 : 0)), [0, 0, 140, 80]);
    expect(lines(path)).toHaveLength(3);
  });

  it('closes along the edge of what was looked at where the figure is cut by it', () => {
    const path = outlinePath(mask(40, 40, () => 255), [0, 0, 40, 40]);
    const bounds = outlineBounds(path) ?? [0, 0, 0, 0];
    expect(lines(path)).toHaveLength(1);
    [0, 0, 40, 40].forEach((side, at) => expect(Math.abs(bounds[at]! - side)).toBeLessThan(0.5));
  });

  it('is empty, and has no bounds, where there is no figure', () => {
    const path = outlinePath(mask(20, 20, () => 0), [0, 0, 20, 20]);
    expect([path, outlineBounds(path)]).toEqual(['', null]);
  });

  it('spares the points on the way between others, and keeps the corners', () => {
    expect(simplified([[0, 0], [1, 0.05], [2, 0], [5, 0], [5, 5]], 0.2)).toEqual([[0, 0], [5, 0], [5, 5]]);
  });
});
