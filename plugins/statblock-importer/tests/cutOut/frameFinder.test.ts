import { describe, expect, it } from 'vitest';
import { squareOf, storedFrames } from '../../src/cutOut/frameFinder';
import type { ImageDraw } from '../../src/source/pdfTypes';

const PAGE = { width: 600, height: 800 };
const image = (visible: ImageDraw['visible']): ImageDraw => ({ bbox: visible ?? [0, 0, 1, 1], visible, kind: 'image' });
const { signal } = new AbortController();

describe('the square a click takes of a picture', () => {
  it('holds the whole of one about as wide as high, and head and shoulders of a tall one, as wide as it is', () => {
    expect([squareOf([100, 100, 300, 280], PAGE), squareOf([100, 100, 220, 500], PAGE)]).toEqual([[96, 86, 304, 294], [100, 100, 220, 220]]);
  });

  it('stays on its page', () => {
    expect([squareOf([0, 700, 200, 800], PAGE), squareOf([-20, 300, 640, 700], PAGE)]).toEqual([[0, 592, 208, 800], [0, 200, 600, 800]]);
  });

  it('is that of the picture on top at the point, and none beside a picture or on the page\'s own ground', async () => {
    const draws = [image([0, 0, 600, 800]), image([100, 100, 400, 400]), image([200, 200, 320, 320])];
    const frames = storedFrames({ imageDraws: async () => draws, pageSize: () => ({ ...PAGE, mediaBox: [0, 0, 600, 800] }) } as never);
    const at = (x: number, y: number): Promise<unknown> => frames.frameAt(0, { x, y }, signal);
    const [top, under, beside] = [await at(250, 250), await at(120, 120), await at(500, 700)];
    expect([top, under, beside]).toEqual([squareOf([200, 200, 320, 320], PAGE), squareOf([100, 100, 400, 400], PAGE), null]);
  });
});
