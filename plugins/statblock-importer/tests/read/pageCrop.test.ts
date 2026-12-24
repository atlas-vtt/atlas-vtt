import { describe, expect, it } from 'vitest';
import {
  clampInsets,
  croppedPageSize,
  cropOf,
  cropVisible,
  detectBookCrop,
  insetsForCustom,
  insetsFromBoxes,
  isCropActive,
  MAX_AUTO_INSET,
  MAX_CUSTOM_INSET,
  NO_CROP,
  pageContentBox,
  pixelContentBox,
  sameCrop,
  samplePagesForCrop,
  type CropDocument,
} from '../../src/read/pageCrop';
import { paperTone, plainPaper } from '../../src/ui/read/paperTone';

function makeRgba(width: number, height: number, bg: [number, number, number], inkRect?: [number, number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      const inInk = inkRect && x >= inkRect[0] && x < inkRect[2] && y >= inkRect[1] && y < inkRect[3];
      data[at] = inInk ? 25 : bg[0];
      data[at + 1] = inInk ? 25 : bg[1];
      data[at + 2] = inInk ? 25 : bg[2];
      data[at + 3] = 255;
    }
  }
  return data;
}

describe('pageCrop model and helpers', () => {
  it('clamps insets safely so visible dimensions stay >= 50%', () => {
    expect(clampInsets({ top: 0.4, right: 0.4, bottom: 0.4, left: 0.4 })).toEqual({
      top: MAX_CUSTOM_INSET,
      right: MAX_CUSTOM_INSET,
      bottom: MAX_CUSTOM_INSET,
      left: MAX_CUSTOM_INSET,
    });
    expect(clampInsets({ top: -0.1, right: Number.NaN, bottom: 0, left: 0 })).toBe(NO_CROP);
    expect(insetsForCustom(0.12, 0.08)).toEqual({ top: 0.08, right: 0.12, bottom: 0.08, left: 0.12 });
    expect(cropVisible({ top: 0.1, right: 0.15, bottom: 0.1, left: 0.05 })).toEqual({ width: 0.8, height: 0.8 });
    expect(croppedPageSize({ width: 400, height: 500 }, { top: 0.1, right: 0.1, bottom: 0.1, left: 0.1 })).toEqual({ width: 320, height: 400 });
    expect(isCropActive(NO_CROP)).toBe(false);
    expect(isCropActive({ top: 0.05, right: 0, bottom: 0, left: 0 })).toBe(true);
  });

  it('parses and compares crop preferences cleanly', () => {
    expect(cropOf({ mode: 'off' })).toBeNull();
    expect(cropOf({ mode: 'auto' })).toEqual({ mode: 'auto' });
    expect(cropOf({ mode: 'custom', x: 0.9, y: -0.2 })).toEqual({ mode: 'custom', x: MAX_CUSTOM_INSET, y: 0 });
    expect(cropOf({ mode: 'custom', x: Number.NaN, y: 0.1 })).toBeNull();
    expect(cropOf('auto')).toBeNull();
    expect(sameCrop(undefined, { mode: 'off' })).toBe(true);
    expect(sameCrop({ mode: 'auto' }, { mode: 'auto' })).toBe(true);
    expect(sameCrop({ mode: 'custom', x: 0.1, y: 0.05 }, { mode: 'custom', x: 0.1, y: 0.05 })).toBe(true);
    expect(sameCrop({ mode: 'custom', x: 0.1, y: 0.05 }, { mode: 'custom', x: 0.12, y: 0.05 })).toBe(false);
  });
});

describe('auto margin detection', () => {
  it('samples interior pages skipping cover page 0 and bounding candidate count', () => {
    expect(samplePagesForCrop(0)).toEqual([]);
    expect(samplePagesForCrop(1)).toEqual([0]);
    expect(samplePagesForCrop(4)).toEqual([1, 2, 3]);
    const sampled = samplePagesForCrop(80);
    expect(sampled[0]).toBe(1);
    expect(sampled[sampled.length - 1]).toBe(78);
    expect(sampled.length).toBeLessThanOrEqual(12);
  });

  it('measures text + non-background art while ignoring parchment backgrounds and tiled backgrounds', () => {
    const size = { width: 400, height: 500 };
    const box = pageContentBox(
      size,
      [
        { x0: 60, y0: 70, x1: 340, y1: 90, text: 'Chapter One' },
        { x0: 60, y0: 410, x1: 220, y1: 425, text: 'Footer text' },
        { x0: 0, y0: 0, x1: 400, y1: 500, text: '   ' },
      ],
      [
        // Full-page parchment background split into two joined halves: must be ignored
        { kind: 'image', bbox: [0, 0, 400, 250], visible: [0, 0, 400, 250] },
        { kind: 'image', bbox: [0, 250, 400, 500], visible: [0, 250, 400, 500] },
        // Real inset illustration extending slightly right of text
        { kind: 'image', bbox: [250, 140, 352, 300], visible: [250, 140, 352, 300] },
      ],
    );
    expect(box).toEqual({ left: 60 / 400, top: 70 / 500, right: 352 / 400, bottom: 425 / 500 });
  });

  it('unions boxes across pages with a 2.5% breathing margin, caps at 0.22, and returns NO_CROP for full-bleed', () => {
    const insets = insetsFromBoxes([
      { left: 0.15, top: 0.12, right: 0.85, bottom: 0.88 },
      { left: 0.1, top: 0.14, right: 0.88, bottom: 0.86 },
    ]);
    // Outermost box is left=0.10, top=0.12, right=0.88 (margin 0.12), bottom=0.88 (margin 0.12)
    expect(insets).toEqual({ left: 0.075, top: 0.095, right: 0.095, bottom: 0.095 });

    // Very deep margins cap safely at MAX_AUTO_INSET (0.22)
    const deep = insetsFromBoxes([{ left: 0.35, top: 0.35, right: 0.65, bottom: 0.65 }]);
    expect(deep).toEqual({ left: MAX_AUTO_INSET, top: MAX_AUTO_INSET, right: MAX_AUTO_INSET, bottom: MAX_AUTO_INSET });

    // Full-bleed (> 92% coverage) returns zero crop gracefully
    expect(insetsFromBoxes([{ left: 0.01, top: 0.01, right: 0.99, bottom: 0.99 }])).toBe(NO_CROP);
  });

  it('detects ink bounds on scanned pages with parchment paper and skips blank pages', () => {
    const parchment = makeRgba(100, 100, [242, 234, 214], [18, 15, 82, 85]);
    // Single speckle in margin should be ignored by minHits >= 2
    parchment[(3 * 100 + 3) * 4] = 10;
    const box = pixelContentBox(parchment, 100, 100);
    expect(box).toEqual({ left: 0.18, top: 0.15, right: 0.82, bottom: 0.85 });

    const blank = makeRgba(100, 100, [242, 234, 214]);
    expect(pixelContentBox(blank, 100, 100)).toBeNull();
  });

  it('runs detectBookCrop across interior pages with pixel fallback when no text layer exists', async () => {
    const scannedRgba = makeRgba(100, 100, [255, 255, 255], [16, 14, 84, 86]);
    const doc: CropDocument = {
      info: { pageCount: 4 },
      pageSize: () => ({ width: 400, height: 500 }),
      // Page 0 cover is full-bleed (must be skipped!), page 1 is blank, pages 2-3 are scanned
      pageText: async (page) => (page === 0 ? [{ x0: 0, y0: 0, x1: 400, y1: 500, text: 'Cover' }] : []),
      imageDraws: async () => [],
      regionImage: async (page) => ({
        width: 100,
        height: 100,
        bitmap: null,
        rgba: page === 1 ? makeRgba(100, 100, [255, 255, 255]) : scannedRgba,
      }),
    };
    const crop = await detectBookCrop(doc);
    expect(crop).toEqual({ left: 0.135, top: 0.115, right: 0.135, bottom: 0.115 });
  });
});

describe('paperTone dark and sepia continuity', () => {
  it('transforms sampled paper and plain paper colours for Sepia and Dark tones', () => {
    const white = { width: 10, height: 10, bitmap: null, rgba: makeRgba(10, 10, [255, 255, 255]) };
    expect(paperTone(white, 'paper')).toBe('rgb(255, 255, 255)');
    expect(paperTone(white, 'sepia')).toBe(plainPaper('sepia'));
    expect(paperTone(white, 'dark')).toBe(plainPaper('dark'));

    const darkCover = { width: 10, height: 10, bitmap: null, rgba: makeRgba(10, 10, [20, 20, 20]) };
    expect(paperTone(darkCover, 'dark')).toBe('rgb(19, 19, 19)');
  });
});
