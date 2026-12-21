import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { PDFDocument, PDFName, PDFOperator, PDFOperatorNames, popGraphicsState, pushGraphicsState } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { loadMupdf, type Mupdf } from '../../src/source/mupdfLoader';
import { pageImageDraws } from '../../src/source/mupdfPictures';
import { renderPictureAlone } from '../../src/source/mupdfPictureAlone';

/**
 * A book stays open while its pictures are found and shown again and again, the garbage collector running between.
 * MuPDF.js hands a device's shades borrowed and would drop them when their wrappers are collected: the shading the
 * document keeps is then freed, and once its memory is reused the next run of the page fails.
 */

const PAGE = 200;

/** A page filled with an axial shading, one image drawn twice over it. */
async function shadedBook(mupdf: Mupdf): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([PAGE, PAGE]);
  const shading = pdf.context.register(pdf.context.obj({
    ShadingType: 2,
    ColorSpace: 'DeviceRGB',
    Coords: [0, 0, PAGE, 0],
    Function: { FunctionType: 2, Domain: [0, 1], C0: [1, 0, 0], C1: [0, 0, 1], N: 1 },
  }));
  page.node.Resources()?.set(PDFName.of('Shading'), pdf.context.obj({ Sh0: shading }));
  page.pushOperators(pushGraphicsState(), PDFOperator.of(PDFOperatorNames.ShadingFill, [PDFName.of('Sh0')]), popGraphicsState());
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 8, 8], false);
  try {
    pixmap.clear(128);
    const image = await pdf.embedPng(pixmap.asPNG());
    page.drawImage(image, { x: 20, y: 20, width: 60, height: 60 });
    page.drawImage(image, { x: 120, y: 20, width: 60, height: 60 });
  } finally {
    pixmap.destroy();
  }
  return pdf.save();
}

setFlagsFromString('--expose-gc');
const collect = runInNewContext('gc') as () => void;

/** Collects the wrappers no longer reached and lets the finalizers that drop them run. */
async function collectGarbage(): Promise<void> {
  for (let round = 0; round < 3; round++) {
    collect();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** Zeroed blocks of many sizes, so memory MuPDF freed is reused and anything still reading it reads zeros. */
function reuseFreedMemory(mupdf: Mupdf): InstanceType<Mupdf['Buffer']>[] {
  const blocks: InstanceType<Mupdf['Buffer']>[] = [];
  for (let size = 16; size <= 1 << 17; size *= 2) for (let copy = 0; copy < 8; copy++) blocks.push(new mupdf.Buffer(new Uint8Array(size)));
  return blocks;
}

describe('a page run again after the wrappers of its last run were collected', () => {
  it('still reads its shading, finds the same draws and renders the same pixels', async () => {
    const { mupdf } = await loadMupdf();
    const doc = mupdf.Document.openDocument(await shadedBook(mupdf), 'application/pdf');
    let blocks: InstanceType<Mupdf['Buffer']>[] = [];
    try {
      const runs: { draws: number; rgba: string }[] = [];
      for (let run = 0; run < 6; run++) {
        const page = doc.loadPage(0);
        try {
          const draws = pageImageDraws(mupdf, page).length;
          const image = renderPictureAlone(mupdf, page, [0, 0, PAGE, PAGE], 1, [0]);
          runs.push({ draws, rgba: image ? Buffer.from(image.rgba).toString('base64') : '' });
        } finally {
          page.destroy();
        }
        await collectGarbage();
        for (const block of blocks) block.destroy();
        blocks = reuseFreedMemory(mupdf);
      }
      expect([runs[0]!.draws, runs[0]!.rgba.length > 0]).toEqual([2, true]);
      expect(runs.slice(1)).toEqual(runs.slice(1).map(() => runs[0]));
    } finally {
      for (const block of blocks) block.destroy();
      doc.destroy();
    }
  });
});
