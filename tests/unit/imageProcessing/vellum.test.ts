import { describe, expect, it } from 'vitest';
import { dominantHue, hsvToRgb, paintVellum, seededRandom } from '../../../src/app/imageProcessing/vellum';

function solid(rgba: readonly [number, number, number, number], count = 16): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(count * 4);
  for (let index = 0; index < count; index++) pixels.set(rgba, index * 4);
  return pixels;
}

const average = (pixels: Uint8ClampedArray, channel: number): number => {
  let sum = 0;
  for (let index = channel; index < pixels.length; index += 4) sum += pixels[index] ?? 0;
  return sum / (pixels.length / 4);
};

describe('the vellum a token stands on', () => {
  it('is opaque everywhere', () => {
    const pixels = paintVellum(48, 0.6, 'goblin');
    for (let index = 3; index < pixels.length; index += 4) expect(pixels[index]).toBe(255);
  });

  it('is the same skin for the same seed and another for another', () => {
    expect(paintVellum(32, 0.1, 'a:goblin:1')).toEqual(paintVellum(32, 0.1, 'a:goblin:1'));
    expect(paintVellum(32, 0.1, 'a:goblin:1')).not.toEqual(paintVellum(32, 0.1, 'a:orc:1'));
  });

  it('is lighter behind the head than at the rim', () => {
    const size = 40;
    const pixels = paintVellum(size, null, 'x');
    const lum = (x: number, y: number): number => pixels[(y * size + x) * 4 + 1] ?? 0;
    expect(lum(20, 16)).toBeGreaterThan(lum(0, size - 1));
  });

  it.each([['navy', [0.1, 0.16, 0.29]], ['black', [0, 0, 0]], ['blood red', [0.42, 0.05, 0.06]], ['white', [1, 1, 1]]] as const)('has the colour someone picked, however dark: %s', (_name, colour) => {
    // The art's lightness moves only a vellum nobody gave a colour of its own.
    const pixels = paintVellum(48, colour, 'x', 0.3);
    colour.forEach((channel, index) => { expect(Math.abs(average(pixels, index) / 255 - channel)).toBeLessThan(0.09); });
  });

  it('leans toward the art\'s hue: a blue creature gets bluer vellum than a red one', () => {
    const blue = paintVellum(24, 0.62, 's');
    const red = paintVellum(24, 0, 's');
    expect(average(blue, 2) - average(blue, 0)).toBeGreaterThan(average(red, 2) - average(red, 0));
  });

  it('reads the hue of the coloured, opaque pixels and none of grey or hidden ones', () => {
    expect(dominantHue(solid([200, 30, 30, 255]))).toBeCloseTo(0, 2);
    expect(dominantHue(solid([30, 30, 200, 255]))).toBeCloseTo(2 / 3, 2);
    expect(dominantHue(solid([128, 128, 128, 255]))).toBeNull();
    expect(dominantHue(solid([30, 30, 200, 20]))).toBeNull();
  });

  it('converts HSV the usual way, and draws numbers in [0, 1) from a seed', () => {
    expect(hsvToRgb(0, 1, 1)).toEqual([1, 0, 0]);
    expect(hsvToRgb(1 / 3, 1, 1).map((value) => Math.round(value))).toEqual([0, 1, 0]);
    const random = seededRandom('seed');
    const values = Array.from({ length: 100 }, random);
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(seededRandom('seed')()).toBe(values[0]);
  });
});
