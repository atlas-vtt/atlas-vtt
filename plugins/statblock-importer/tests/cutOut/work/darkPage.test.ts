import { deflateSync } from 'node:zlib';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { cutFromPaper, settleEdges } from '../../../src/cutOut/edges';
import { createFigureFinder } from '../../../src/cutOut/figure/figureFinder';
import { CutHost } from '../../../src/cutOut/work/CutHost';
import { CutOuts } from '../../../src/cutOut/work/CutOuts';
import { PointHost } from '../../../src/cutOut/work/PointHost';
import { loadMupdf } from '../../../src/source/mupdfLoader';
import { openMupdf } from '../../../src/source/mupdfSource';
import { readFigureModel } from '../../../vite/figureModel.mts';

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function makeCirclePng(w: number, h: number, fill: [number, number, number], bg: [number, number, number, number]): Uint8Array {
  const raw = new Uint8Array(h * (1 + w * 4));
  const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.35;
  for (let y = 0; y < h; y++) {
    const row = y * (1 + w * 4);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const inside = Math.hypot(x - cx, y - cy) <= r;
      const p = row + 1 + x * 4;
      if (inside) { raw[p] = fill[0]; raw[p + 1] = fill[1]; raw[p + 2] = fill[2]; raw[p + 3] = 255; }
      else { raw[p] = bg[0]; raw[p + 1] = bg[1]; raw[p + 2] = bg[2]; raw[p + 3] = bg[3]; }
    }
  }
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, w); iv.setUint32(4, h);
  ihdr[8] = 8; ihdr[9] = 6;
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

describe('a click on a dark page', () => {
  it('takes nothing where the page is empty, and the creature where it stands', async () => {
    const { mupdf } = await loadMupdf();
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    page.drawRectangle({ x: 0, y: 0, width: 600, height: 800, color: rgb(18 / 255, 18 / 255, 22 / 255) });
    page.drawText('SHADOW CREATURE', { x: 40, y: 740, size: 18, font, color: rgb(1, 1, 1) });
    page.drawText('AC 14 HP 25 SPD 30', { x: 40, y: 715, size: 11, font, color: rgb(1, 1, 1) });
    const img = await doc.embedPng(makeCirclePng(128, 128, [230, 190, 90], [18, 18, 22, 255]));
    page.drawImage(img, { x: 200, y: 150, width: 200, height: 200 });
    const bytes = await doc.save();

    const outcome = openMupdf(mupdf, { bytes, sha256: 'r026-dark-page' });
    expect(outcome.kind).toBe('opened');
    if (outcome.kind !== 'opened') return;
    const src = outcome.source;
    const finder = createFigureFinder({ loadModel: () => Promise.resolve(readFigureModel()) });
    const host = new CutHost({
      prepare: (bare, framed, print, found) => finder.prepare(bare, framed, print, found),
      paper: cutFromPaper,
      settle: settleEdges,
      toBitmap: ({ width, height, rgba }) => Promise.resolve({ width, height, bitmap: null, rgba }),
      encode: () => Promise.resolve(new ArrayBuffer(1)),
    });
    const points = new PointHost({ pointed: (image, at, print) => finder.pointed(image, at, print), paper: cutFromPaper, know: host.know });
    const cuts = new CutOuts(
      {
        pageSize: (p) => src.info().pages[p]!,
        pageArt: (p, a, f, s, o) => Promise.resolve(src.pageArt!(p, a, f, s, o)),
        imageDraws: (p) => Promise.resolve(src.imageDraws!(p)),
      },
      { ask: (req) => host.answer(req), point: (req) => points.answer(req) },
    );

    try {
      expect(await cuts.frameAt(0, { x: 450, y: 150 })).toBeNull();
      const [x0, y0, x1, y1] = (await cuts.frameAt(0, { x: 300, y: 550 })) ?? [0, 0, 600, 800];
      expect([x0 > 150, y0 > 400, x1 < 450, y1 < 700]).toEqual([true, true, true, true]);
    } finally {
      finder.dispose();
      src.close();
    }
  }, 60_000);
});
