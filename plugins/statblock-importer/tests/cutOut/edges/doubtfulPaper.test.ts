import { describe, expect, it } from 'vitest';
import type { Mask } from '../../../src/cutOut/cutOut';
import type { RenderedImage } from '../../../src/source/pdfTypes';
import { placedFigure } from './drawing';

const SIDE = 200;
const inside = (x: number, y: number, [x0, y0, x1, y1]: readonly [number, number, number, number]): boolean => x >= x0 && x < x1 && y >= y0 && y < y1;
const FIGURE = [30, 20, 170, 180] as const;
/** Two patches of bare paper deep in a red figure: the white shirt it wears, and the gap under its arm. */
const SHIRT = [70, 50, 100, 80] as const;
const GAP = [70, 110, 100, 140] as const;

function page(): RenderedImage {
  const rgba = new Uint8ClampedArray(SIDE * SIDE * 4).fill(255);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) if (inside(x, y, FIGURE) && !inside(x, y, SHIRT) && !inside(x, y, GAP)) rgba.set([170, 40, 30], (y * SIDE + x) * 4);
  return { width: SIDE, height: SIDE, rgba };
}

/** The figure as it was looked at. */
const seen = (value: (x: number, y: number) => number): Mask => ({ width: SIDE, height: SIDE, data: Uint8Array.from({ length: SIDE * SIDE }, (_, at) => value(at % SIDE, Math.floor(at / SIDE))) });
const alphaIn = (image: RenderedImage, [x0, y0, x1, y1]: readonly [number, number, number, number]): number => image.rgba[(((y0 + y1) >> 1) * SIDE + ((x0 + x1) >> 1)) * 4 + 3]!;

describe('plain paper within a figure', () => {
  it('stays, and is said to be doubtful, where the page alone is asked', () => {
    const { image, doubtful } = placedFigure(page());
    expect([alphaIn(image, SHIRT), alphaIn(image, GAP), doubtful]).toEqual([255, 255, true]);
  });

  it('is a gap where the figure was seen to leave it out, and white cloth where it was seen as part of it', () => {
    const { image, doubtful } = placedFigure(page(), seen((x, y) => (inside(x, y, FIGURE) && !inside(x, y, GAP) ? 255 : 0)));
    expect([alphaIn(image, SHIRT), alphaIn(image, GAP), doubtful]).toEqual([255, 0, false]);
  });

  it('stays where the figure around it was not seen either', () => {
    const { image } = placedFigure(page(), seen((x, y) => (inside(x, y, FIGURE) && y < 90 ? 255 : 0)));
    expect(alphaIn(image, GAP)).toBe(255);
  });
});
