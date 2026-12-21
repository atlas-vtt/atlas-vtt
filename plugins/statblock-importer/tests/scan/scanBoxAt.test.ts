import { describe, expect, it } from 'vitest';
import { OCR_RASTER_WIDTH, readBook, scanBoxes } from '../../src/scan/scanBook';
import { scanBoxAt } from '../../src/scan/scanBoxAt';
import type { GrayImage, OcrLine, ScanBox } from '../../src/scan/scanTypes';
import { BOX, drawnBook, PAGE, sameLineEngine } from './scanPages';

const SCALE = OCR_RASTER_WIDTH / PAGE.width;
const RECOGNISED: OcrLine = { text: 'AC 15', x0: 20, y0: 30, x1: 120, y1: 60, baseline: 58, words: [{ text: 'AC', confidence: 96, x0: 20, y0: 30, x1: 60, y1: 60 }, { text: '15', confidence: 93, x0: 80, y0: 32, x1: 120, y1: 60 }] };
const DOUBTFUL: OcrLine = { ...RECOGNISED, text: 'AC I5', words: RECOGNISED.words.map((word) => (word.text === '15' ? { ...word, text: 'I5' } : word)) };

function going(): AbortSignal {
  return new AbortController().signal;
}

async function collect(boxes: AsyncGenerator<ScanBox, void, undefined>): Promise<ScanBox[]> {
  const out: ScanBox[] = [];
  for await (const box of boxes) out.push(box);
  return out;
}

describe('a box drawn on a page', () => {
  it('is read as drawn, in the page\'s large picture alone, its band cleaned and recognised', async () => {
    const book = drawnBook([{ frames: [BOX] }], false);
    const bands: GrayImage[] = [];
    const box = await scanBoxAt(book.source, sameLineEngine(RECOGNISED, bands), 0, BOX, going());
    expect(book.rendered).toEqual([`0@${OCR_RASTER_WIDTH}`]);
    expect(box?.rect).toEqual({ x0: Math.round(BOX.x0 * SCALE), y0: Math.round(BOX.y0 * SCALE), x1: Math.round(BOX.x1 * SCALE), y1: Math.round(BOX.y1 * SCALE) });
    expect(box?.parts.map((part) => part.role)).toEqual(['column']);
    const band = box?.parts[0]?.rect ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
    expect(bands.map((image) => [image.width, image.height])).toEqual([[band.x1 - band.x0, band.y1 - band.y0]]);
    expect(new Set(bands[0]?.data)).toEqual(new Set([0, 255]));
    expect(box?.parts[0]?.ocr[0]).toMatchObject({ text: 'AC 15', x0: 20 + band.x0, baseline: 58 + band.y0 });
    expect(box?.parts[0]?.layer.map((word) => word.text)).toEqual(['AC 15', 'HP 81']);
  });

  it('reads a statblock the scan did not find, where the page\'s hidden text marks none', async () => {
    const book = drawnBook([{ frames: [BOX] }], false);
    const unmarked = { ...book.source, layerLines: () => Promise.resolve([]) };
    expect(await collect(scanBoxes(unmarked, sameLineEngine(RECOGNISED)))).toEqual([]);
    const box = await scanBoxAt(unmarked, sameLineEngine(RECOGNISED), 0, BOX, going());
    expect(readBook(box ? [box] : [], new Map())[0]?.fields).toMatchObject({ ac: 15 });
  });

  it('takes the second looks its reading asks for, as a box the scan found does', async () => {
    let looked = 0;
    const engine = {
      ...sameLineEngine(DOUBTFUL),
      recogniseDigits: (): Promise<string> => {
        looked++;
        return Promise.resolve('15');
      },
    };
    const box = await scanBoxAt(drawnBook([{ frames: [BOX] }], false).source, engine, 0, BOX, going());
    expect(looked).toBe(2);
    expect(box?.parts[0]?.looks?.map((look) => look.text)).toEqual(['15']);
    expect(readBook(box ? [box] : [], new Map())[0]?.flags).not.toContain('ac-doubtful');
  });

  it('keeps to the page where the box is drawn past its edge, and reads nothing in a sliver', async () => {
    const book = drawnBook([{ frames: [BOX] }], false);
    const past = await scanBoxAt(book.source, sameLineEngine(RECOGNISED), 0, { ...BOX, x1: PAGE.width + 40, y1: PAGE.height + 40 }, going());
    expect(past?.rect).toMatchObject({ x1: OCR_RASTER_WIDTH, y1: Math.round(PAGE.height * SCALE) });
    expect(await scanBoxAt(book.source, sameLineEngine(RECOGNISED), 0, { ...BOX, x1: BOX.x0 + 2 }, going())).toBeNull();
  });
});
