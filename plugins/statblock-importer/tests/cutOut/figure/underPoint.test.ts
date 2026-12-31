import { describe, expect, it } from 'vitest';
import type { Mask } from '../../../src/cutOut/cutOut';
import { emptyAt, figureUnder } from '../../../src/cutOut/figure/underPoint';
import type { RenderedImage } from '../../../src/source/pdfTypes';

const SIDE = 480;
type Inside = (x: number, y: number) => boolean;
const mask = (inside: Inside): Mask => ({ width: SIDE, height: SIDE, data: Uint8Array.from({ length: SIDE * SIDE }, (_, i) => (inside(i % SIDE, Math.floor(i / SIDE)) ? 255 : 0)) });
const disc = (cx: number, cy: number, r: number): Inside => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;

describe('what the page tells of a place', () => {
  const two = mask((x, y) => disc(120, 240, 70)(x, y) || disc(205, 240, 6)(x, y) && x > 196 || disc(360, 240, 70)(x, y));

  it('is the figure pointed at, with what hovers close to it, and not its neighbour', () => {
    const found = figureUnder(two, { x: 120, y: 240 })!;
    const at = (x: number, y: number): number => found.data[y * SIDE + x]!;
    expect([at(120, 240), at(204, 240), at(360, 240)]).toEqual([255, 255, 0]);
  });

  it('is a figure a click misses by a hair, and none where it misses by more', () => {
    expect(figureUnder(two, { x: 120, y: 166 })).not.toBeNull();
    expect(figureUnder(two, { x: 120, y: 150 })).toBeNull();
    expect(figureUnder(two, { x: 120, y: 130 }, true)?.data[240 * SIDE + 120]).toBe(255);
  });

  it('is empty paper where that is stained, shaded and grainy too', () => {
    const page: RenderedImage = { width: SIDE, height: SIDE, rgba: new Uint8ClampedArray(SIDE * SIDE * 4) };
    for (let i = 0; i < SIDE * SIDE; i++) {
      const [x, y] = [i % SIDE, Math.floor(i / SIDE)];
      const shade = 225 - x / 16 + 8 * Math.sin(y / 60) + ((x * 7 + y * 13) % 11);
      page.rgba.set(disc(330, 300, 90)(x, y) ? [90, 40, 30, 255] : [shade, shade - 12, shade - 34, 255], i * 4);
    }
    expect([emptyAt(page, { x: 40, y: 400 }), emptyAt(page, { x: 330, y: 300 })]).toEqual([true, false]);
  });

  it('is not the black of a silhouette, though that runs out of the picture', () => {
    const page: RenderedImage = { width: SIDE, height: SIDE, rgba: new Uint8ClampedArray(SIDE * SIDE * 4) };
    for (let i = 0; i < SIDE * SIDE; i++) page.rgba.set(i % SIDE < 200 ? [8, 8, 10, 255] : [250, 250, 250, 255], i * 4);
    expect([emptyAt(page, { x: 90, y: 240 }), emptyAt(page, { x: 380, y: 240 })]).toEqual([false, true]);
  });

  it('is empty paper where one colour goes on to the edge, not a black robe on it nor a painting', () => {
    const page: RenderedImage = { width: SIDE, height: SIDE, rgba: new Uint8ClampedArray(SIDE * SIDE * 4) };
    for (let i = 0; i < SIDE * SIDE; i++) {
      const [x, y] = [i % SIDE, Math.floor(i / SIDE)];
      const painted = y > 300 ? (x * 31 + y * 17) % 90 : 0;
      const value = y > 300 ? 60 + painted : disc(240, 150, 100)(x, y) ? 5 : 246 + ((x + y) % 3);
      page.rgba.set([value, value, value, 255], i * 4);
    }
    expect([emptyAt(page, { x: 20, y: 20 }), emptyAt(page, { x: 240, y: 150 }), emptyAt(page, { x: 240, y: 400 })]).toEqual([true, false, false]);
  });
});
