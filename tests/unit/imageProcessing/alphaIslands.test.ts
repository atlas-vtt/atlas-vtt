import { describe, expect, it } from 'vitest';
import { ISLAND_CELL, STRAY_ISLAND_SHARE, dropIslands, strayIslands } from '../../../src/app/imageProcessing/alphaIslands';

/** A transparent `width` × `height` RGBA image with opaque (or `alpha`) rectangles. */
function art(width: number, height: number, rects: Array<[number, number, number, number, number?]>): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (const [left, top, right, bottom, alpha = 255] of rects) {
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) rgba.set([80, 120, 200, alpha], (y * width + x) * 4);
  }
  return rgba;
}

const alphas = (rgba: Uint8ClampedArray): number[] => Array.from({ length: rgba.length / 4 }, (_, at) => rgba[at * 4 + 3] ?? 0);

describe('stray scraps of cut-out art', () => {
  it('marks a part far smaller than the subject as stray', () => {
    // Subject 40 × 40 opaque; scrap 6 × 2 at half alpha: 0.4 % of the subject's alpha.
    const rgba = art(64, 64, [[10, 5, 50, 45], [20, 58, 26, 60, 128]]);
    const cells = strayIslands(rgba, 64, 64);
    expect(cells).not.toBeNull();
    expect(cells![58 * 64 + 22]).toBe(ISLAND_CELL.stray);
    expect(cells![20 * 64 + 20]).toBe(ISLAND_CELL.kept);
    dropIslands(rgba, 64, 64, cells!, 64, 64);
    expect(alphas(rgba).filter((alpha) => alpha > 0)).toHaveLength(40 * 40);
  });

  it('keeps a part drawn apart that is not small, and finds nothing stray then', () => {
    // A 6 × 6 part: 2.25 % of the subject, above the share.
    expect(36 / 1600).toBeGreaterThan(STRAY_ISLAND_SHARE);
    expect(strayIslands(art(64, 64, [[10, 5, 50, 45], [56, 2, 62, 8]]), 64, 64)).toBeNull();
  });

  it('never joins two parts through faint pixels, and drops the scrap at any size without touching the subject', () => {
    // A faint bridge (alpha 4) between the subject and the scrap does not join them.
    const small = art(64, 64, [[10, 5, 50, 45], [28, 45, 30, 57, 4], [20, 57, 28, 59, 100]]);
    const cells = strayIslands(small, 64, 64)!;
    expect(cells[58 * 64 + 25]).toBe(ISLAND_CELL.stray);
    // The same art at four times the size: the scrap and its rim go, the subject keeps every pixel.
    const large = art(256, 256, [[40, 20, 200, 180], [80, 228, 112, 236, 100]]);
    dropIslands(large, 256, 256, cells, 64, 64);
    const left = alphas(large);
    expect(left[232 * 256 + 100]).toBe(0);
    expect(left.filter((alpha) => alpha === 255)).toHaveLength(160 * 160);
  });

  it('finds nothing stray in art of one part, or with no alpha at all', () => {
    expect(strayIslands(art(16, 16, [[2, 2, 14, 14]]), 16, 16)).toBeNull();
    expect(strayIslands(art(16, 16, []), 16, 16)).toBeNull();
  });
});
