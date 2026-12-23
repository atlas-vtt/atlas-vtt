import { describe, expect, it } from 'vitest';
import { borderPaper, hasOwnAlpha, keyOutPaper } from '../../../src/app/imageProcessing/paperKey';
import { seededRandom } from '../../../src/app/imageProcessing/vellum';

type Paint = (x: number, y: number) => readonly [number, number, number, number?];

/** A `size` square of RGBA bytes painted per pixel, with a little seeded noise as a JPEG has. */
function picture(size: number, paint: Paint, noise = 2): Uint8ClampedArray {
  const random = seededRandom('noise');
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b, a = 255] = paint(x, y);
      const index = (y * size + x) * 4;
      pixels.set([r, g, b].map((value) => value + (random() - 0.5) * 2 * noise), index);
      pixels[index + 3] = a;
    }
  }
  return pixels;
}

const alphaAt = (pixels: Uint8ClampedArray, size: number, x: number, y: number): number => pixels[(y * size + x) * 4 + 3] ?? -1;
const PAPER: readonly [number, number, number] = [250, 248, 244];
const INK: readonly [number, number, number] = [40, 50, 90];

/** A dark disc on paper whose edge is anti-aliased over about a pixel. */
function discOnPaper(size: number): Paint {
  return (x, y) => {
    const cover = Math.min(1, Math.max(0, size * 0.3 - Math.hypot(x - size / 2, y - size / 2) + 0.5));
    return [0, 1, 2].map((channel) => (PAPER[channel] ?? 0) * (1 - cover) + (INK[channel] ?? 0) * cover) as [number, number, number];
  };
}

describe('the paper art was printed on', () => {
  it('is recognised along a plain light border, even where the art runs off it', () => {
    const size = 100;
    // The art reaches the bottom edge across a fifth of it.
    const pixels = picture(size, (x, y) => (y > 80 && x > 40 && x < 60 ? INK : PAPER));
    const paper = borderPaper(pixels, size, size);
    expect(paper).not.toBeNull();
    expect(Math.abs(((paper ?? 0) >> 16) - (PAPER[0] ?? 0))).toBeLessThan(4);
  });

  it('is not found along a painting\'s varied edge', () => {
    const size = 100;
    const pixels = picture(size, (x, y) => [(x * 7 + y * 3) % 256, (x * 2 + y * 9) % 256, (x * y) % 256]);
    expect(borderPaper(pixels, size, size)).toBeNull();
  });

  it('counts a darker border only when nearly all of it is one colour', () => {
    const size = 100;
    expect(borderPaper(picture(size, () => [60, 90, 70], 1), size, size)).not.toBeNull();
    // A dark border the art runs off across a fifth of it is a painting's, not paper.
    expect(borderPaper(picture(size, (x, y) => (y > 80 && x > 40 && x < 60 ? INK : [60, 90, 70]), 1), size, size)).toBeNull();
  });

  it('leaves art with transparency of its own alone', () => {
    expect(hasOwnAlpha(picture(20, (x) => [10, 10, 10, x < 10 ? 0 : 255]))).toBe(true);
    expect(hasOwnAlpha(picture(20, () => [10, 10, 10]))).toBe(false);
  });
});

describe('keying out the paper', () => {
  it('makes the paper reached from the border transparent and keeps the art opaque', () => {
    const size = 80;
    const pixels = picture(size, discOnPaper(size));
    const keyed = keyOutPaper(pixels, size, size, borderPaper(pixels, size, size) ?? 0);
    expect(keyed).toBeGreaterThan(size * size * 0.6);
    expect(alphaAt(pixels, size, 2, 2)).toBe(0);
    expect(alphaAt(pixels, size, 10, 40)).toBe(0);
    expect(alphaAt(pixels, size, 40, 40)).toBe(255);
    expect(alphaAt(pixels, size, 40, 25)).toBe(255);
  });

  it('keeps a light area the art encloses, such as an eye behind an ink line', () => {
    const size = 80;
    // An ink ring two pixels wide around a paper-coloured middle.
    const pixels = picture(size, (x, y) => {
      const distance = Math.hypot(x - 40, y - 40);
      return distance >= 14 && distance <= 16 ? INK : PAPER;
    });
    keyOutPaper(pixels, size, size, borderPaper(pixels, size, size) ?? 0);
    expect(alphaAt(pixels, size, 40, 40)).toBe(255);
    expect(alphaAt(pixels, size, 40, 30)).toBe(255);
    expect(alphaAt(pixels, size, 5, 40)).toBe(0);
  });

  it('gives the edge soft coverage without a light fringe', () => {
    const size = 80;
    const pixels = picture(size, discOnPaper(size), 0);
    keyOutPaper(pixels, size, size, borderPaper(pixels, size, size) ?? 0);
    const radius = size * 0.3;
    let partial = 0;
    let lightest = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const alpha = alphaAt(pixels, size, x, y);
        if (alpha === 0) continue;
        // Every visible pixel is the ink's colour, the paper taken out of it.
        lightest = Math.max(lightest, pixels[(y * size + x) * 4] ?? 0);
        if (alpha < 255 && Math.abs(Math.hypot(x - size / 2, y - size / 2) - radius) < 2.5) partial++;
      }
    }
    expect(partial).toBeGreaterThan(2 * Math.PI * radius * 0.8);
    expect(lightest).toBeLessThan((INK[0] ?? 0) + 30);
  });
});
