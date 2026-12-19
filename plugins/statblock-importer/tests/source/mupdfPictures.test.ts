import { describe, expect, it } from 'vitest';
import { pagePictures } from '../../src/read/pagePictures';
import { pageImageDraws } from '../../src/source/mupdfPictures';
import { openSyntheticBook } from '../support/syntheticBook';

/**
 * The pictures of the invented book's pages, as MuPDF runs them without decoding an image: its parchment page has
 * none, its art is one picture, its two tiles side by side are one, and its small ornament on every page is none.
 */

async function picturesOn(page: number): Promise<{ rects: number[][]; kinds: string[] }> {
  const { mupdf, bytes } = await openSyntheticBook();
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const opened = doc.loadPage(page);
    try {
      const draws = pageImageDraws(mupdf, opened);
      const bounds = opened.getBounds();
      const { pictures } = pagePictures(draws, { width: bounds[2] - bounds[0], height: bounds[3] - bounds[1] });
      return { rects: pictures.map((picture) => picture.rect.map(Math.round)), kinds: draws.map((draw) => draw.kind) };
    } finally {
      opened.destroy();
    }
  } finally {
    doc.destroy();
  }
}

describe('the pictures of a real PDF\'s pages', () => {
  it('finds none on a page whose only image is its parchment', async () => {
    expect((await picturesOn(0)).rects).toEqual([]);
  });

  it('finds a piece of art where it lies, and not the ornament drawn beside it', async () => {
    const { rects, kinds } = await picturesOn(1);
    expect([rects, kinds.length]).toEqual([[[54, 70, 174, 190]], 2]);
  });

  it('takes two tiles drawn side by side as one picture', async () => {
    expect((await picturesOn(2)).rects).toEqual([[318, 70, 558, 190]]);
  });
});
