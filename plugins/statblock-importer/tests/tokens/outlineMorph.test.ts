import { describe, expect, it } from 'vitest';
import { edgeDistances } from '../../src/tokens/outlineMorph';

describe('how far a pixel is from a figure\'s edge', () => {
  it('is as far as the nearest pixel on the other side, less inside than out', () => {
    // A figure 20 pixels wide and 10 high in a picture of 40 by 30.
    const [width, height] = [40, 30];
    const inside = (x: number, y: number): boolean => x >= 10 && x < 30 && y >= 10 && y < 20;
    const data = Uint8Array.from({ length: width * height }, (_, at) => (inside(at % width, Math.floor(at / width)) ? 255 : 0));
    const away = edgeDistances({ width, height, data });
    const nearest = (x: number, y: number): number => {
      let least = Infinity;
      for (let at = 0; at < data.length; at++) if (inside(at % width, Math.floor(at / width)) !== inside(x, y)) least = Math.min(least, Math.hypot(at % width - x, Math.floor(at / width) - y));
      return inside(x, y) ? 0.5 - least : least - 0.5;
    };
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) expect(Math.abs(away[y * width + x]! - nearest(x, y))).toBeLessThan(0.51);
    expect([away[0]! > 13, away[15 * width + 20]! < -4]).toEqual([true, true]);
  });
});
