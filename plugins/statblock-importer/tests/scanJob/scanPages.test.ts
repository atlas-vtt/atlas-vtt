import { createHash } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { readingRoute } from '../../src/scanJob/reading/readingRoute';
import { workerScanPages } from '../../src/book/workerScanPages';
import { loadMupdf } from '../../src/source/mupdfLoader';
import type { GrayImage, LayerLine } from '../../src/scan/scanTypes';
import type { PdfDocInfo } from '../../src/source/pdfTypes';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import { WorkerTaskError, type OpenResult, type WorkerRequest } from '../../src/worker/protocol';
import { WorkerHost } from '../../src/worker/workerHost';
import { makeBook } from '../fixtures/pdf/makeBook';
import { PageWriter, PAGE_HEIGHT, PAGE_WIDTH } from '../fixtures/pdf/pageWriter';
import { encodePng } from '../fixtures/pdf/png';

/**
 * A scanned page as a recogniser leaves it: one picture over the whole page (white, with a dark
 * band where a heading was printed) and the recognised text drawn invisibly where it stands.
 */
async function scannedBook(layer: 'invisible' | 'under' = 'invisible'): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const side = 64;
  const pixels = new Uint8Array(side * side * 3).fill(255);
  // Rows 8 to 15 of 64: the band lies between an eighth and a quarter of the page's height.
  for (let y = 8; y < 16; y++) pixels.fill(20, y * side * 3, (y + 1) * side * 3);
  const picture = await doc.embedPng(encodePng(side, side, pixels, 3));
  for (let index = 0; index < 2; index++) {
    const page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    const writer = new PageWriter(page, index);
    const lines: readonly [number, string, number][] = [[140, 'ABOLETH', 18], [170, 'Large Aberration, Lawful Evil', 10], [190, 'AC 17   Initiative +7 (17)', 10]];
    // Some recognisers draw the text as ordinary text and lay the page's picture over it.
    if (layer === 'under') for (const [baseline, text, size] of lines) writer.text(72, baseline, text, font, size);
    page.drawImage(picture, { x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT });
    if (layer === 'invisible') for (const [baseline, text, size] of lines) writer.invisible(72, baseline, text, font, size);
  }
  return doc.save();
}

function host(): WorkerHost {
  return new WorkerHost({ loadRuntime: loadMupdf, sha256: (bytes) => Promise.resolve(createHash('sha256').update(bytes).digest('hex')) });
}

async function opened(target: WorkerHost, bytes: Uint8Array): Promise<PdfDocInfo> {
  const result = (await target.handle({ method: 'open', file: new Blob([bytes]) })).result as OpenResult;
  if (result.kind !== 'opened') throw new Error(`The PDF did not open: ${result.kind}`);
  return result.info;
}

describe('a scanned PDF in the worker', () => {
  it('is routed to the scan tab, and a book with text is not', async () => {
    const target = host();
    const scan = await opened(target, await scannedBook());
    expect(scan.textCoverage.kind).toBe('none');
    expect(scan.textCoverage.scanned).toEqual([0, 1]);
    expect(readingRoute(scan)).toEqual({ kind: 'scan' });
    // A book made as a PDF has pictures behind its pages too, with its text drawn over them.
    const book = await opened(target, (await makeBook()).bytes);
    expect(book.textCoverage.scanned).toEqual([]);
    expect(readingRoute(book)).toEqual({ kind: 'text' });
    expect(readingRoute({ ...scan, mayExtract: false })).toEqual({ kind: 'refused', refusal: { kind: 'no-extraction' } });
    expect(readingRoute({ ...scan, pageCount: 0, pages: [] })).toEqual({ kind: 'refused', refusal: { kind: 'no-text' } });
  });

  it('knows a scan whose recognised text is drawn visibly and lies under the picture', async () => {
    const info = await opened(host(), await scannedBook('under'));
    expect(info.textCoverage.kind).toBe('all');
    expect(info.textCoverage.scanned).toEqual([0, 1]);
    expect(readingRoute(info)).toEqual({ kind: 'scan' });
    // Most pages scans is enough; a few that are not (a cover made as a PDF page) change nothing.
    const mostly = { ...info, textCoverage: { ...info.textCoverage, sampled: [0, 1, 2, 3, 4], withText: [0, 1, 2, 3, 4], scanned: [0, 1, 2, 3] } };
    expect(readingRoute(mostly)).toEqual({ kind: 'scan' });
    expect(readingRoute({ ...mostly, textCoverage: { ...mostly.textCoverage, scanned: [0, 1, 2] } })).toEqual({ kind: 'text' });
    expect(readingRoute({ ...info, textCoverage: { sampled: [0, 1], withText: [0, 1], kind: 'all' } })).toEqual({ kind: 'text' });
  });

  it('hands out the hidden text layer as lines of words in page points', async () => {
    const target = host();
    await opened(target, await scannedBook());
    const lines = (await target.handle({ method: 'scan-layer', page: 1 })).result as LayerLine[];
    expect(lines.map((line) => line.text)).toEqual(['ABOLETH', 'Large Aberration, Lawful Evil', 'AC 17   Initiative +7 (17)']);
    const [name, type, armour] = lines;
    if (!name || !type || !armour) throw new Error('A line is missing.');
    expect(type.words.map((word) => word.text)).toEqual(['Large', 'Aberration,', 'Lawful', 'Evil']);
    expect(armour.words.map((word) => word.text)).toEqual(['AC', '17', 'Initiative', '+7', '(17)']);
    // The baseline of the name is 140 pt below the top; its box stands on it, 72 pt from the left.
    expect(name.x0).toBeGreaterThan(70);
    expect(name.x0).toBeLessThan(76);
    expect(name.y0).toBeLessThan(140);
    expect(name.y1).toBeGreaterThan(139);
    expect(name.y1).toBeLessThan(150);
    for (const line of lines) {
      let right = line.x0 - 1;
      for (const word of line.words) {
        expect(word.x0).toBeGreaterThanOrEqual(right);
        expect(word.x1).toBeGreaterThan(word.x0);
        expect([word.y0, word.y1]).toEqual([line.y0, line.y1]);
        right = word.x1;
      }
      expect(line.x1).toBeCloseTo(right, 1);
    }
  });

  it('renders a whole page as luminance at the width asked for, and transfers its pixels', async () => {
    const target = host();
    await opened(target, await scannedBook());
    const reply = await target.handle({ method: 'scan-gray', page: 0, width: 306 });
    const raster = reply.result as GrayImage;
    expect([raster.width, raster.height]).toEqual([306, 396]);
    expect(raster.data).toHaveLength(306 * 396);
    expect(reply.transfer).toEqual([raster.data.buffer]);
    const at = (x: number, y: number): number => raster.data[y * raster.width + x] ?? -1;
    // White paper, and the dark band between an eighth and a quarter of the height.
    expect(at(150, 20)).toBeGreaterThan(240);
    expect(at(150, 75)).toBeLessThan(40);
    expect(at(150, 300)).toBeGreaterThan(240);
  });
});

describe('the pages a reader is handed', () => {
  const info = { pageCount: 3, pages: [{ width: 612, height: 792 }, { width: 612, height: 792 }, { width: 400, height: 200 }] } as unknown as PdfDocInfo;

  function client(answer: (request: WorkerRequest) => unknown): Pick<PdfWorkerClient, 'call'> {
    const call = (request: WorkerRequest): Promise<unknown> => new Promise((resolve) => resolve(answer(request)));
    return { call: call as PdfWorkerClient['call'] };
  }

  it('come from the worker', async () => {
    const lines: LayerLine[] = [{ text: 'AC 17', x0: 1, y0: 2, x1: 3, y1: 4, words: [] }];
    const pages = workerScanPages(client((request) => (request.method === 'scan-layer' ? lines : { width: 2, height: 1, data: new Uint8Array(2) })), info, new AbortController().signal);
    expect(pages.pageCount()).toBe(3);
    expect(pages.pageSize(2)).toEqual({ width: 400, height: 200 });
    expect(await pages.layerLines(0)).toEqual(lines);
    expect((await pages.renderGray(0, 2)).data).toHaveLength(2);
    expect(pages.skipped).toEqual([]);
  });

  it('hand on a page the worker cannot give as a blank one, and list it', async () => {
    const pages = workerScanPages(client((request) => {
      throw new WorkerTaskError(request.method === 'scan-layer' ? 'page-failed' : 'hung', 'Page 3 took too long and was skipped.');
    }), info, new AbortController().signal);
    expect(await pages.layerLines(2)).toEqual([]);
    const blank = await pages.renderGray(2, 100);
    expect([blank.width, blank.height]).toEqual([100, 50]);
    expect(blank.data.every((value) => value === 255)).toBe(true);
    expect(pages.skipped).toEqual([2]);
  });

  it('end with a reading that was stopped', async () => {
    const pages = workerScanPages(client(() => {
      throw new WorkerTaskError('aborted', 'Cancelled.');
    }), info, new AbortController().signal);
    await expect(pages.renderGray(0, 100)).rejects.toMatchObject({ kind: 'aborted' });
    await expect(pages.layerLines(0)).rejects.toMatchObject({ kind: 'aborted' });
    expect(pages.skipped).toEqual([]);
  });
});
