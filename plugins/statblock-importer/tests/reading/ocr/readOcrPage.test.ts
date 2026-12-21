import { describe, expect, it } from 'vitest';
import { wordInk } from '../../../src/scan/pixels/wordInk';
import { wordSlant } from '../../../src/scan/pixels/wordSlant';
import type { GrayImage, OcrLine } from '../../../src/scan/scanTypes';
import { readOcrPage } from '../../../src/textReader/ocr/readOcrPage';

/** White paper with upright bars `stroke` pixels wide in grey `ink`, two strokes apart, in the box. */
function bars(width: number, height: number, box: { x0: number; y0: number; x1: number; y1: number }, stroke: number, ink: number): GrayImage {
  const data = new Uint8Array(width * height).fill(255);
  for (let y = box.y0; y < box.y1; y++) {
    for (let x = box.x0; x < box.x1; x++) if ((x - box.x0) % (stroke * 3) < stroke) data[y * width + x] = ink;
  }
  return { width, height, data };
}

describe('what a word\'s pixels tell', () => {
  it('measures the width of upright strokes, and tells print from a faint texture', () => {
    const box = { x0: 10, y0: 10, x1: 70, y1: 40 };
    expect(wordInk(bars(80, 50, box, 2, 10), box).stroke).toBeCloseTo(2, 5);
    expect(wordInk(bars(80, 50, box, 5, 10), box).stroke).toBeCloseTo(5, 5);
    expect(wordInk(bars(80, 50, box, 2, 10), box).inked).toBe(true);
    expect(wordInk(bars(80, 50, box, 2, 100), box).inked).toBe(false);
  });
});

describe('one page recognised whole', () => {
  it('gives the words in page points, each measured in its pixels', async () => {
    const image = bars(200, 100, { x0: 20, y0: 20, x1: 100, y1: 40 }, 3, 10);
    const read: OcrLine[] = [{ text: '| Speed', x0: 4, y0: 20, x1: 100, y1: 40, baseline: 38, words: [{ text: '|', confidence: 40, x0: 4, y0: 20, x1: 6, y1: 40 }, { text: 'Speed', confidence: 91, x0: 20, y0: 20, x1: 100, y1: 40 }] }];
    const seen: GrayImage[] = [];
    const page = await readOcrPage(3, 80, (at, width) => {
      expect([at, width]).toEqual([3, 2500]);
      return Promise.resolve(image);
    }, { recognisePage: (picture) => {
      seen.push(picture);
      return Promise.resolve(read);
    } });
    expect(seen).toHaveLength(1);
    expect(page.page).toBe(3);
    expect(page.lines).toHaveLength(1);
    expect(page.lines[0]?.words.map((word) => word.text)).toEqual(['|', 'Speed']);
    expect(page.lines[0]?.words[1]?.box).toEqual([8, 8, 40, 16]);
    expect(page.lines[0]?.words[1]?.stroke).toBeCloseTo(3 / 2.5, 5);
    expect(page.lines[0]?.baseline).toBeCloseTo(15.2, 5);
  });
});

describe('how far a word leans', () => {
  /** Upright bars 3 pixels wide, sheared right by `lean` per pixel up. */
  function leaning(lean: number): GrayImage {
    const width = 120;
    const height = 40;
    const data = new Uint8Array(width * height).fill(255);
    for (let y = 5; y < 35; y++) {
      const shift = Math.round(lean * (34 - y));
      for (let bar = 10; bar < 90; bar += 12) for (let x = bar + shift; x < bar + shift + 3; x++) data[y * width + x] = 0;
    }
    return { width, height, data };
  }

  it('reads upright strokes as upright and sheared ones as italic', () => {
    const box = { x0: 0, y0: 5, x1: 120, y1: 35 };
    expect(wordSlant(leaning(0), box)).toBe(0);
    expect(wordSlant(leaning(0.2), box)).toBeCloseTo(0.2, 5);
  });
});
