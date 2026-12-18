import { describe, expect, it } from 'vitest';
import { COVER_FORMATS, DEFAULT_COVER, coverShape, heightShare } from '../../../src/app/packages/components/asset-manager/utils/coverFormats';

const formatOf = (id: string): { width: number; height: number } => {
  const format = COVER_FORMATS.find((each) => each.id === id)!;
  return { width: format.width, height: format.height };
};

describe('a cover\'s shape', () => {
  it('is its format\'s, for a picture drawn at that format\'s size or a few pixels off it', () => {
    expect(coverShape(850, 1100)).toEqual(formatOf('letter'));
    expect(coverShape(612, 792)).toEqual(formatOf('letter'));
    expect(coverShape(840, 1100)).toEqual(formatOf('letter'));
    expect(coverShape(600, 900)).toEqual(formatOf('trade'));
    expect(coverShape(550, 850)).toEqual(formatOf('digest'));
    expect(coverShape(800, 800)).toEqual(formatOf('square'));
    expect(coverShape(1100, 850)).toEqual(formatOf('letter-landscape'));
    expect(coverShape(1123, 794)).toEqual(formatOf('a4-landscape'));
  });

  it('is one shape for A4 and A5, which differ only in scale', () => {
    expect(coverShape(595, 842)).toEqual(coverShape(420, 595));
    expect(heightShare(coverShape(595, 842))).toBeCloseTo(Math.SQRT2);
  });

  it('takes the nearest format where two are within reach', () => {
    // 6 × 9 is 1.5, 5.5 × 8.5 is 1.545: 1.51 is a trade paperback, 1.54 a digest.
    expect(coverShape(1000, 1510)).toEqual(formatOf('trade'));
    expect(coverShape(1000, 1540)).toEqual(formatOf('digest'));
  });

  it('is the picture\'s own beyond four percent of every format, within sane bounds', () => {
    expect(heightShare(coverShape(1000, 1200))).toBeCloseTo(1.2);
    expect(heightShare(coverShape(1000, 1700))).toBeCloseTo(1.7);
    expect(heightShare(coverShape(1000, 5000))).toBe(2);
    expect(heightShare(coverShape(5000, 1000))).toBe(0.5);
  });

  it('is Letter for a picture without a size, as before its picture is read', () => {
    expect(coverShape(0, 0)).toEqual(DEFAULT_COVER);
    expect(DEFAULT_COVER).toEqual(formatOf('letter'));
  });
});
