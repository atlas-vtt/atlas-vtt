import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { pagePictures } from '../../src/read/pagePictures';
import { loadMupdf, type Mupdf } from '../../src/source/mupdfLoader';
import { pageImageDraws } from '../../src/source/mupdfPictures';
import { renderPictureAlone } from '../../src/source/mupdfPictureAlone';
import type { RenderedImage } from '../../src/source/pdfTypes';

/**
 * A picture drawn alone, as the players are shown it: a red picture with a text panel laid over it and a blue picture
 * over its corner. Its render holds the red alone, the panel and the blue left out, half-seen red as half-seen.
 */

const PAGE = 300;

/** A `side`-square PNG of `[r, g, b, a]`, its left half `leftAlpha` opaque where given. */
function png(mupdf: Mupdf, side: number, color: readonly [number, number, number], leftAlpha = 255): Uint8Array {
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, side, side], true);
  try {
    const pixels = pixmap.getPixels();
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const at = (y * side + x) * 4;
        const alpha = x < side / 2 ? leftAlpha : 255;
        pixels[at] = Math.round((color[0] * alpha) / 255);
        pixels[at + 1] = Math.round((color[1] * alpha) / 255);
        pixels[at + 2] = Math.round((color[2] * alpha) / 255);
        pixels[at + 3] = alpha;
      }
    }
    return pixmap.asPNG();
  } finally {
    pixmap.destroy();
  }
}

async function pictureAlone(leftAlpha = 255): Promise<{ readonly image: RenderedImage; readonly rect: number[] }> {
  const { mupdf } = await loadMupdf();
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([PAGE, PAGE]);
  // Red art 50..250 (pdf-lib counts from the bottom), a black panel and text over it, blue art over its corner.
  page.drawImage(await pdf.embedPng(png(mupdf, 40, [220, 20, 20], leftAlpha)), { x: 50, y: 50, width: 200, height: 200 });
  page.drawRectangle({ x: 70, y: 100, width: 120, height: 40, color: rgb(0, 0, 0) });
  page.drawText('PANEL', { x: 80, y: 160, size: 30, font: await pdf.embedFont(StandardFonts.HelveticaBold), color: rgb(0, 0, 0) });
  page.drawImage(await pdf.embedPng(png(mupdf, 40, [20, 20, 220])), { x: 200, y: 200, width: 80, height: 80 });
  const doc = mupdf.Document.openDocument(await pdf.save(), 'application/pdf');
  try {
    const opened = doc.loadPage(0);
    try {
      const { pictures } = pagePictures(pageImageDraws(mupdf, opened), { width: PAGE, height: PAGE });
      const red = pictures.find((picture) => Math.round(picture.rect[0]) === 50);
      if (!red) throw new Error(`no red picture among ${JSON.stringify(pictures)}`);
      const image = renderPictureAlone(mupdf, opened, red.rect, 1, red.draws);
      if (!image) throw new Error('nothing drawn');
      return { image, rect: [...red.rect] };
    } finally {
      opened.destroy();
    }
  } finally {
    doc.destroy();
  }
}

/** The pixel at page point `(x, y)` from the top, in a render of the picture at 1 pixel per point. */
function at({ image, rect }: { readonly image: RenderedImage; readonly rect: number[] }, x: number, y: number): number[] {
  const i = ((Math.floor(y - rect[1]!)) * image.width + Math.floor(x - rect[0]!)) * 4;
  return [...image.rgba.slice(i, i + 4)];
}

describe('a picture drawn alone', () => {
  it('holds its own image where text, a panel and another picture lie over it', async () => {
    const alone = await pictureAlone();
    expect([alone.image.width, alone.image.height]).toEqual([200, 200]);
    // Under the panel (page y 300-120), under the text's letters, under the blue picture's corner: red.
    for (const [x, y] of [[130, 180], [90, 130], [92, 134], [230, 80]] as const) expect(at(alone, x, y), `${x},${y}`).toEqual([220, 20, 20, 255]);
  });

  it('keeps what of its image is half seen half seen, its colour straight', async () => {
    const alone = await pictureAlone(128);
    const [r, g, b, a] = at(alone, 60, 150);
    expect(a).toBeGreaterThan(120);
    expect(a).toBeLessThan(136);
    expect([Math.abs(r! - 220) <= 3, Math.abs(g! - 20) <= 3, Math.abs(b! - 20) <= 3]).toEqual([true, true, true]);
  });
});
