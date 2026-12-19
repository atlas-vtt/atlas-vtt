import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { pictureAt, pagePictures } from '../../src/read/pagePictures';
import type { ImageDraw } from '../../src/source/pdfTypes';

/** Which images of a page are pictures to show, by the rules read off real books, on an invented 600 by 800 page. */

const PAGE = { width: 600, height: 800 };
const image = (visible: Rect | null, kind: ImageDraw['kind'] = 'image'): ImageDraw => ({ bbox: visible ?? [0, 0, 1, 1], visible, kind });
const rects = (draws: readonly ImageDraw[]): Rect[] => pagePictures(draws, PAGE).pictures.map((picture) => picture.rect);

describe('the pictures of a page', () => {
  it('leaves out the page\'s paper, a picture over most of the page, as the whole page of a scan', () => {
    const { pictures, count } = pagePictures([image([0, 0, 600, 800]), image([10, 10, 590, 760]), image([100, 100, 300, 300])], PAGE);
    expect([pictures.map((picture) => picture.rect), count.background]).toEqual([[[100, 100, 300, 300]], 2]);
  });

  it('leaves out ornaments and icons under its least share of the page, rules and bands along the page, and logos lower than its least side', () => {
    const { pictures, count } = pagePictures([
      image([280, 20, 320, 60]),
      image([20, 740, 580, 795]),
      image([0, 0, 70, 420]),
      image([100, 400, 300, 455]),
      image([450, 100, 520, 170]),
      image([100, 100, 160, 200]),
    ], PAGE);
    expect([pictures.map((picture) => picture.rect), count.small]).toEqual([[[100, 100, 160, 200]], 5]);
  });

  it('leaves out stencils, what is drawn into a mask or a pattern, and an image of which nothing shows', () => {
    const { pictures, count } = pagePictures([image([0, 0, 200, 200], 'stencil'), image([0, 0, 200, 200], 'mask'), image([0, 0, 200, 200], 'pattern'), image(null)], PAGE);
    expect([pictures, count.unseen]).toEqual([[], 4]);
  });

  it('takes strips and tiles that meet edge to edge, a hair apart or a hair over, as one picture', () => {
    const { pictures, count } = pagePictures([
      image([100, 100, 300, 150]),
      image([100, 151, 300, 200]),
      image([100, 199, 300, 250]),
      image([300, 100, 400, 250]),
    ], PAGE);
    expect([pictures.map((picture) => picture.rect), count.joined]).toEqual([[[100, 100, 400, 250]], 3]);
  });

  it('keeps two pictures apart that overlap more than a hair or only touch at a corner', () => {
    expect(rects([image([100, 100, 300, 300]), image([250, 250, 450, 450]), image([450, 450, 550, 550])])).toEqual([[100, 100, 300, 300], [250, 250, 450, 450], [450, 450, 550, 550]]);
  });

  it('shows what of a picture the page or a clip leaves', () => {
    expect(rects([{ bbox: [-50, 500, 300, 900], visible: [0, 500, 300, 800], kind: 'image' }])).toEqual([[0, 500, 300, 800]]);
  });
});

describe('the picture under the pointer', () => {
  const { pictures } = pagePictures([image([100, 100, 300, 300]), image([250, 250, 450, 450])], PAGE);

  it('is the one drawn last where two overlap, and none beside them', () => {
    expect([pictureAt(pictures, { x: 280, y: 280 })?.rect, pictureAt(pictures, { x: 120, y: 120 })?.rect, pictureAt(pictures, { x: 50, y: 50 })]).toEqual([[250, 250, 450, 450], [100, 100, 300, 300], null]);
  });
});
