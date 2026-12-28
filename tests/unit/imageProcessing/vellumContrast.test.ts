import { describe, expect, it } from 'vitest';
import { MIN_VELLUM_CONTRAST, contrastLightness, withContrast } from '../../../src/app/imageProcessing/vellumContrast';
import { labOfRgb } from '../../../src/app/imageProcessing/oklab';
import { hsvToRgb, paintVellum } from '../../../src/app/imageProcessing/vellum';

const hueAngle = (rgb: readonly [number, number, number]): number => {
  const [, a, b] = labOfRgb(rgb);
  return Math.atan2(b, a);
};

/** The vellum an Acid Burrower (pale pink, hue 0.03) got before: pink at 0.905 behind the head, 0.766 at the rim. */
const PINK = { inner: hsvToRgb(0.03, 0.15, 0.965), outer: hsvToRgb(0.03, 0.28, 0.84) };

describe('the vellum\'s contrast with its art', () => {
  it(`keeps the rim at least ${MIN_VELLUM_CONTRAST} lighter than pale art, without changing the hue`, () => {
    const subject = 0.57;
    const lifted = withContrast(PINK, subject);
    expect(labOfRgb(lifted.outer)[0]).toBeGreaterThanOrEqual(subject + MIN_VELLUM_CONTRAST - 1e-3);
    expect(labOfRgb(lifted.inner)[0]).toBeGreaterThan(labOfRgb(lifted.outer)[0]);
    expect(hueAngle(lifted.inner)).toBeCloseTo(hueAngle(PINK.inner), 2);
    expect(hueAngle(lifted.outer)).toBeCloseTo(hueAngle(PINK.outer), 2);
  });

  it('leaves the vellum of dark art as it is', () => {
    expect(withContrast(PINK, 0.3)).toBe(PINK);
    expect(withContrast(PINK, null)).toBe(PINK);
  });

  it('lifts as far as it may where the contrast cannot be had, and deepens only for art lighter than any vellum', () => {
    // A glowing wisp (0.85) on vellum of 0.92 / 0.80 gets lighter vellum, never a grey one.
    const glowing = contrastLightness(0.92, 0.8, 0.85);
    expect(glowing.inner).toBeGreaterThanOrEqual(0.92);
    expect(glowing.outer).toBeGreaterThan(0.8);
    // A white ghost (0.99) gets vellum whose lightest tone stands the contrast below it.
    const ghost = contrastLightness(0.93, 0.8, 0.99);
    expect(ghost.inner).toBeCloseTo(0.99 - MIN_VELLUM_CONTRAST, 6);
    expect(ghost.outer).toBeLessThan(ghost.inner);
  });

  it('paints lighter vellum behind pale art than behind dark art of the same hue', () => {
    const mean = (pixels: Uint8ClampedArray): number => {
      let sum = 0;
      for (let index = 0; index < pixels.length; index += 4) sum += (pixels[index] ?? 0) + (pixels[index + 1] ?? 0) + (pixels[index + 2] ?? 0);
      return sum / pixels.length;
    };
    expect(mean(paintVellum(32, 0.03, 's', 0.6))).toBeGreaterThan(mean(paintVellum(32, 0.03, 's', 0.2)) + 5);
  });
});
