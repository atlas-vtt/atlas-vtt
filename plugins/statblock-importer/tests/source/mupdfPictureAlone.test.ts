import { PDFDocument, StandardFonts, rgb, type PDFPage } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { pagePictures } from '../../src/read/pagePictures';
import { loadMupdf, type Mupdf } from '../../src/source/mupdfLoader';
import { pageImageDraws } from '../../src/source/mupdfPictures';
import { renderPictureAlone } from '../../src/source/mupdfPictureAlone';
import { renderPictureShown } from '../../src/source/mupdfPictureShown';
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

/** A `side`-square PNG of black line art: a frame and a diagonal, transparent between. */
function lineArtPng(mupdf: Mupdf, side: number): Uint8Array {
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, side, side], true);
  try {
    pixmap.clear();
    const pixels = pixmap.getPixels();
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) pixels[(y * side + x) * 4 + 3] = x < 2 || y < 2 || x >= side - 2 || y >= side - 2 || Math.abs(x - y) < 2 ? 255 : 0;
    return pixmap.asPNG();
  } finally {
    pixmap.destroy();
  }
}

type Render = typeof renderPictureAlone;

/** The picture whose left edge is at page point 50, drawn by `render` at 1 pixel per point. */
async function drawnPicture(draw: (mupdf: Mupdf, pdf: PDFDocument, page: PDFPage) => Promise<void>, render: Render = renderPictureAlone): Promise<{ readonly image: RenderedImage; readonly rect: number[] }> {
  const { mupdf } = await loadMupdf();
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([PAGE, PAGE]);
  await draw(mupdf, pdf, page);
  const doc = mupdf.Document.openDocument(await pdf.save(), 'application/pdf');
  try {
    const opened = doc.loadPage(0);
    try {
      const { pictures } = pagePictures(pageImageDraws(mupdf, opened), { width: PAGE, height: PAGE });
      const picture = pictures.find((each) => Math.round(each.rect[0]) === 50);
      if (!picture) throw new Error(`no picture at 50 among ${JSON.stringify(pictures)}`);
      const image = render(mupdf, opened, picture.rect, 1, picture.draws);
      if (!image) throw new Error('nothing drawn');
      return { image, rect: [...picture.rect] };
    } finally {
      opened.destroy();
    }
  } finally {
    doc.destroy();
  }
}

/** Red art 50..250 (pdf-lib counts from the bottom), a black panel and text over it, blue art over its corner. */
const pictureAlone = (leftAlpha = 255, render: Render = renderPictureAlone): ReturnType<typeof drawnPicture> =>
  drawnPicture(async (mupdf, pdf, page) => {
    page.drawImage(await pdf.embedPng(png(mupdf, 40, [220, 20, 20], leftAlpha)), { x: 50, y: 50, width: 200, height: 200 });
    page.drawRectangle({ x: 70, y: 100, width: 120, height: 40, color: rgb(0, 0, 0) });
    page.drawText('PANEL', { x: 80, y: 160, size: 30, font: await pdf.embedFont(StandardFonts.HelveticaBold), color: rgb(0, 0, 0) });
    page.drawImage(await pdf.embedPng(png(mupdf, 40, [20, 20, 220])), { x: 200, y: 200, width: 80, height: 80 });
  }, render);

const PARCHMENT = [236, 222, 190] as const;

/** Black line art 50..250 on a parchment page, a caption's lines running across its empty upper part. */
const lineArtOnParchment = (render: Render): ReturnType<typeof drawnPicture> =>
  drawnPicture(async (mupdf, pdf, page) => {
    page.drawRectangle({ x: 0, y: 0, width: PAGE, height: PAGE, color: rgb(PARCHMENT[0] / 255, PARCHMENT[1] / 255, PARCHMENT[2] / 255) });
    page.drawImage(await pdf.embedPng(lineArtPng(mupdf, 100)), { x: 50, y: 50, width: 200, height: 200 });
    const font = await pdf.embedFont(StandardFonts.TimesRoman);
    for (let line = 0; line < 3; line++) page.drawText('A caption runs over the drawing', { x: 70, y: 225 - line * 14, size: 11, font, color: rgb(0.1, 0.1, 0.1) });
  }, render);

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

describe('a picture shown to the players', () => {
  it('lays line art on the parchment the book drew it on, opaque, the caption over it left out', async () => {
    const [shown, alone] = await Promise.all([lineArtOnParchment(renderPictureShown), lineArtOnParchment(renderPictureAlone)]);
    const opaque = shown.image.rgba.every((value, index) => index % 4 !== 3 || value === 255);
    // Wherever the drawing leaves the page, the caption's lines included: parchment. On the frame and the diagonal: black.
    const notParchment = Array.from({ length: alone.image.width * alone.image.height }, (_, pixel) => pixel * 4)
      .filter((index) => alone.image.rgba[index + 3] === 0)
      .filter((index) => [...shown.image.rgba.slice(index, index + 3)].some((value, channel) => value !== PARCHMENT[channel])).length;
    expect([opaque, notParchment, at(shown, 150, 120), at(shown, 51, 51), at(shown, 150, 150)]).toEqual([true, 0, [...PARCHMENT, 255], [0, 0, 0, 255], [0, 0, 0, 255]]);
  });

  it('keeps a picture that covers its area as drawn alone', async () => {
    const [shown, alone] = await Promise.all([pictureAlone(255, renderPictureShown), pictureAlone()]);
    expect(shown.image).toEqual(alone.image);
  });
});
