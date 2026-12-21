import type { Device, Matrix, Page, Rect as MupdfRect } from 'mupdf';
import { describe, expect, it, vi } from 'vitest';
import type { Mupdf } from '../../src/source/mupdfLoader';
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

  it('destroys every Image and ColorSpace wrapper handed to its MuPDF device', () => {
    const destroyed: string[] = [];
    const makeHandle = (name: string): { destroy: () => void } => ({ destroy: vi.fn(() => void destroyed.push(name)) });
    let callbacks: Record<string, (...args: unknown[]) => unknown> = {};
    const fakeMupdf = {
      Matrix: { identity: [1, 0, 0, 1, 0, 0] as Matrix },
      Rect: { transform: (_rect: MupdfRect, ctm: Matrix): MupdfRect => [ctm[4], ctm[5], ctm[4] + ctm[0], ctm[5] + ctm[3]] },
      Device: class {
        constructor(cbs: Record<string, (...args: unknown[]) => unknown>) { callbacks = cbs; }
        close(): void {}
        destroy(): void { destroyed.push('device'); }
      },
    } as unknown as Mupdf;
    const fakePage = {
      getBounds: (): MupdfRect => [0, 0, 100, 100],
      run(_device: Device): void {
        callbacks.clipImageMask?.(makeHandle('clipImage'), [50, 0, 0, 50, 0, 0]);
        callbacks.fillImage?.(makeHandle('fillImage'), [40, 0, 0, 40, 5, 5], 1);
        callbacks.fillImageMask?.(makeHandle('maskImage'), [20, 0, 0, 20, 10, 10], makeHandle('colorspace'), [0], 1);
        callbacks.popClip?.();
      },
    } as unknown as Page;
    const draws = pageImageDraws(fakeMupdf, fakePage);
    expect(draws).toHaveLength(2);
    expect(destroyed).toEqual(['clipImage', 'fillImage', 'maskImage', 'colorspace', 'device']);
  });
});
