import { describe, expect, it } from 'vitest';
import { SUBJECT_MARGIN, alphaBox, cropHolds, hasPaintedShadow, subjectLightness, subjectPlacement } from '../../../src/app/imageProcessing/artSubject';

type Paint = (x: number, y: number) => readonly [number, number, number, number];

function picture(width: number, height: number, paint: Paint): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixels.set(paint(x, y), (y * width + x) * 4);
  return pixels;
}

const CLEAR = [0, 0, 0, 0] as const;

describe('the subject of cut-out art', () => {
  it('is boxed by its pixels, faint ones included', () => {
    const pixels = picture(50, 40, (x, y) => (x >= 10 && x < 30 && y >= 5 && y < 35 ? [200, 0, 0, x === 10 ? 30 : 255] : CLEAR));
    expect(alphaBox(pixels, 50, 40)).toEqual({ left: 10, top: 5, right: 30, bottom: 35 });
    expect(alphaBox(picture(4, 4, () => CLEAR), 4, 4)).toBeNull();
  });

  it('gets a crop that holds all of it in its middle, with a margin', () => {
    const art = { width: 1000, height: 600 };
    const box = { left: 100, top: 200, right: 500, bottom: 400 };
    const placement = subjectPlacement(art, box);
    expect(cropHolds(placement, art, box)).toBe(true);
    // The square is the box's longer side plus a margin each side, centred on the box.
    const side = art.width / placement.width;
    expect(side).toBeCloseTo(400 / (1 - 2 * SUBJECT_MARGIN), 6);
    const left = art.width / 2 - placement.centerX * side;
    const top = art.height / 2 - placement.centerY * side;
    expect(left + side / 2).toBeCloseTo(300, 6);
    expect(top + side / 2).toBeCloseTo(300, 6);
  });

  it('knows a crop that would cut it', () => {
    const art = { width: 1000, height: 1000 };
    const box = { left: 100, top: 100, right: 900, bottom: 900 };
    expect(cropHolds({ centerX: 0.5, centerY: 0.5, width: 1 }, art, box)).toBe(true);
    // A face crop showing the middle half cuts the subject.
    expect(cropHolds({ centerX: 0.5, centerY: 0.5, width: 2 }, art, box)).toBe(false);
  });

  it('has the mean lightness of its body, its soft shadow left out', () => {
    const white = picture(10, 10, () => [255, 255, 255, 255]);
    expect(subjectLightness(white)).toBeCloseTo(1, 3);
    const withShadow = picture(10, 10, (x) => (x < 5 ? [255, 255, 255, 255] : [0, 0, 0, 120]));
    expect(subjectLightness(withShadow)).toBeCloseTo(1, 3);
    expect(subjectLightness(picture(4, 4, () => CLEAR))).toBeNull();
  });
});

describe('a painted ground shadow', () => {
  /** A creature (an opaque block) standing over `ground` drawn along its bottom. */
  const creature = (ground: (x: number, y: number) => readonly [number, number, number, number]): Uint8ClampedArray =>
    picture(100, 100, (x, y) => {
      if (x >= 20 && x < 80 && y >= 10 && y < 70) return [150, 90, 60, 255];
      if (x >= 10 && x < 90 && y >= 70 && y < 85) return ground(x, y);
      return CLEAR;
    });

  it('is found as a soft, dark skirt along the bottom', () => {
    expect(hasPaintedShadow(creature(() => [30, 25, 20, 90]), 100, 100)).toBe(true);
  });

  it('is not found where nothing soft lies under the creature, nor under a light glow', () => {
    expect(hasPaintedShadow(creature(() => CLEAR), 100, 100)).toBe(false);
    expect(hasPaintedShadow(creature(() => [240, 240, 200, 90]), 100, 100)).toBe(false);
    expect(hasPaintedShadow(creature(() => [30, 25, 20, 255]), 100, 100)).toBe(false);
    expect(hasPaintedShadow(picture(20, 20, () => [10, 10, 10, 255]), 20, 20)).toBe(false);
  });
});
