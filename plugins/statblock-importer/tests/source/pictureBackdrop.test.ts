import { describe, expect, it } from 'vitest';
import { pictureOnBackdrop } from '../../src/source/pictureBackdrop';
import type { RenderedImage } from '../../src/source/pdfTypes';

/**
 * A picture drawn alone, laid on a backdrop for the players: on the paper the book drew it on where its ink shows
 * there, otherwise on white or near black, whichever its ink shows on; a picture that covers its area is kept as drawn.
 */

type Rgba = readonly [number, number, number, number];

const SIDE = 40;
const PARCHMENT = [236, 222, 190] as const;
const CLEAR: Rgba = [0, 0, 0, 0];

function image(side: number, paint: (x: number, y: number) => Rgba): RenderedImage {
  const rgba = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) rgba.set(paint(x, y), (y * side + x) * 4);
  return { width: side, height: side, rgba };
}

const pixel = (shown: RenderedImage, x: number, y: number): number[] => [...shown.rgba.slice((y * shown.width + x) * 4, (y * shown.width + x) * 4 + 4)];

/** Line art: a frame and a cross of `ink`, transparent between. */
const lineArt = (ink: readonly [number, number, number]): RenderedImage =>
  image(SIDE, (x, y) => (x < 2 || y < 2 || x >= SIDE - 2 || y >= SIDE - 2 || Math.abs(x - y) < 2 ? [...ink, 255] : CLEAR));

/** The page under the picture at a quarter of its pixels: `paper`, with lines of black text across its upper half. */
const page = (paper: readonly [number, number, number]): RenderedImage => image(SIDE / 4, (x, y) => (y < 4 && y % 2 === 0 && x % 3 !== 0 ? [0, 0, 0, 255] : [...paper, 255]));

const near = (actual: readonly number[], expected: readonly number[], by = 3): boolean => actual.every((value, at) => Math.abs(value - expected[at]!) <= by);

describe('a picture on its backdrop', () => {
  it('lays dark line art on the paper the book drew it on, the text on that paper left out', () => {
    const shown = pictureOnBackdrop(lineArt([10, 10, 10]), () => page(PARCHMENT));
    expect([pixel(shown, 20, 30), pixel(shown, 0, 0), pixel(shown, 20, 20), pixel(shown, 30, 4)]).toEqual([[...PARCHMENT, 255], [10, 10, 10, 255], [10, 10, 10, 255], [...PARCHMENT, 255]]);
  });

  it('lays dark line art on white where the paper is too dark for it', () => {
    const shown = pictureOnBackdrop(lineArt([10, 10, 10]), () => page([40, 36, 34]));
    expect([pixel(shown, 20, 30), pixel(shown, 0, 0)]).toEqual([[255, 255, 255, 255], [10, 10, 10, 255]]);
  });

  it('lays dark line art on white where no paper shows around it', () => {
    const covered = image(SIDE, (x, y) => (x < SIDE / 2 || y < SIDE / 2 ? [10, 10, 10, 255] : [10, 10, 10, 100]));
    const shown = pictureOnBackdrop(covered, () => page(PARCHMENT));
    expect(near(pixel(shown, 30, 30), [10 + ((255 - 10) * 155) / 255, 10 + ((255 - 10) * 155) / 255, 10 + ((255 - 10) * 155) / 255, 255])).toBe(true);
  });

  it('lays white line art on a dark backdrop', () => {
    const shown = pictureOnBackdrop(lineArt([250, 250, 250]), () => page([255, 255, 255]));
    const [r, g, b, a] = pixel(shown, 20, 30);
    expect([r! < 40, g! < 40, b! < 40, a, pixel(shown, 0, 0)]).toEqual([true, true, true, 255, [250, 250, 250, 255]]);
  });

  it('keeps a painting that covers its area as drawn, without rendering the page', () => {
    const painting = image(SIDE, (x, y) => [x * 6, y * 6, 120, x === 0 && y < 10 ? 0 : 255]);
    let rendered = false;
    const shown = pictureOnBackdrop(painting, () => {
      rendered = true;
      return page(PARCHMENT);
    });
    expect([shown, rendered]).toEqual([painting, false]);
  });

  it('lays a coloured vignette with soft edges on its parchment, half-seen edges mixed into it', () => {
    const centre = (SIDE - 1) / 2;
    const vignette = image(SIDE, (x, y) => {
      const out = Math.hypot(x - centre, y - centre) / centre;
      return [200, 170, 120, out < 0.6 ? 255 : out > 1 ? 0 : Math.round(255 * (1 - (out - 0.6) / 0.4))];
    });
    const shown = pictureOnBackdrop(vignette, () => page(PARCHMENT));
    const edge = vignette.rgba[(20 * SIDE + 36) * 4 + 3]! / 255;
    expect([pixel(shown, 0, 39), pixel(shown, 20, 20), near(pixel(shown, 36, 20), [200 * edge + PARCHMENT[0] * (1 - edge), 170 * edge + PARCHMENT[1] * (1 - edge), 120 * edge + PARCHMENT[2] * (1 - edge), 255])]).toEqual([
      [...PARCHMENT, 255],
      [200, 170, 120, 255],
      true,
    ]);
  });
});
