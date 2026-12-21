import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'vitest';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { openMupdf } from '../../src/source/mupdfSource';
import { levels } from '../../src/scan/pixels/levels';
import { OCR_RASTER_WIDTH } from '../../src/scan/scanBook';
import { OCR_TEXT_VERSION, type OcrTextPage } from '../../src/textReader/ocr/ocrText';
import { pageLines, readOcrPage, type PageDrawer } from '../../src/textReader/ocr/readOcrPage';
import { createNodeOcrEngine } from '../scan/ocr/nodeOcrEngine';
import { corpusDir } from './corpusBooks';
import { keptOcrPage, writeOcrPage } from './ocrCache';

/**
 * Recognises the scanned books of the unknown suite page by page with the plugin's recogniser under
 * Node and keeps each page (`ocrCache`), so the suites read them as the plugin reads a Book it
 * recognised before. `ATLAS_OCR_BOOKS=<hash start,…>` names the books; `ATLAS_OCR_SHARD=<k>/<n>`
 * takes every n-th page from the k-th, so n processes share a book; pages kept already are passed
 * over. A page kept by an older version is recognised again, or with `ATLAS_OCR_REMEASURE=1` only
 * measured again in its pixels at the words' kept places, where only the measuring changed.
 * Skipped without `ATLAS_OCR_BOOKS`.
 */

const books = (process.env.ATLAS_OCR_BOOKS ?? '').split(',').filter(Boolean);
const [shard, shards] = (process.env.ATLAS_OCR_SHARD ?? '0/1').split('/').map(Number);
const REMEASURE = process.env.ATLAS_OCR_REMEASURE === '1';

/** The kept page's words measured again in a new drawing of the page, at the places they were recognised. */
async function measuredAgain(kept: OcrTextPage, pageWidth: number, draw: PageDrawer): Promise<OcrTextPage> {
  const levelled = levels(await draw(kept.page, OCR_RASTER_WIDTH));
  const scale = levelled.width / Math.max(1, pageWidth);
  const pixels = (box: readonly [number, number, number, number]): { x0: number; y0: number; x1: number; y1: number } => ({ x0: box[0] * scale, y0: box[1] * scale, x1: box[2] * scale, y1: box[3] * scale });
  const lines = kept.lines.map((line) => ({ ...pixels(line.box), text: '', baseline: line.baseline * scale, words: line.words.map((word) => ({ ...pixels(word.box), text: word.text, confidence: word.confidence })) }));
  return { page: kept.page, lines: pageLines(lines, levelled, scale) };
}

describe.skipIf(books.length === 0)('recognising the scanned books', () => {
  it.each(books)('%s', async (book) => {
    const { mupdf } = await loadMupdf();
    const engine = await createNodeOcrEngine();
    const bytes = new Uint8Array(readFileSync(path.join(corpusDir(), 'text-lab/unknown/pdfs', `${book}.pdf`)));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const opened = openMupdf(mupdf, { bytes, sha256 });
    if (opened.kind !== 'opened') throw new Error(`${book} did not open`);
    const { source } = opened;
    const info = source.info();
    const began = performance.now();
    let read = 0;
    try {
      for (let page = shard ?? 0; page < info.pageCount; page += shards ?? 1) {
        const kept = keptOcrPage(sha256, page);
        if (kept?.version === OCR_TEXT_VERSION) continue;
        const width = info.pages[page]?.width ?? 1;
        const draw: PageDrawer = (at, wide) => Promise.resolve(source.renderPageGray(at, wide));
        writeOcrPage(sha256, kept && REMEASURE ? await measuredAgain(kept.page, width, draw) : await readOcrPage(page, width, draw, engine));
        read++;
        if (read % 10 === 0) console.log(`${book}: ${read} pages in ${((performance.now() - began) / 1000).toFixed(0)} s`);
      }
    } finally {
      source.close();
      await engine.dispose();
    }
    console.log(`${book}: ${read} pages recognised in ${((performance.now() - began) / 1000).toFixed(1)} s`);
  }, 7_200_000);
});
