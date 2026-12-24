import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import { pageEdges } from '../../src/scan/pixels/edgeRuns';
import { EDGE_RASTER_WIDTH, OCR_RASTER_WIDTH, scanBoxes, type ScanSource } from '../../src/scan/scanBook';
import type { OcrEngine, PageEdges, Rect, ScanBox, ScanLook } from '../../src/scan/scanTypes';
import { pageContext } from '../../src/scan/vocabulary';
import { monsterTruth, scoreAgainstGolden } from '../scan/goldenScore';
import { openMupdfScanSource } from '../scan/mupdfScanSource';
import { createNodeOcrEngine } from '../scan/ocr/nodeOcrEngine';
import { cachedBoxesText, cachedEdgesOf, type CachedEdges } from '../scan/scanLabFormat';
import type { Golden } from './corpusBooks';
import { bookEdges, bookWidths, BOOKS, cached, cachedBook, GOLDEN, hasCaches, hasPdfs, isBook, looksOf, PDF_DIR, SCORED } from './scanCorpus';
import { doubtSummary, noteTruth, readKeptBoxes } from './scanReading';

/**
 * The scanned books of the local corpus themselves (`ATLAS_SCAN_PDFS`: a folder with a
 * `<book>.pdf` for each book of the cache folder); skipped without them.
 *
 * - Pages are rendered and the pixel stages held to the caches, on every tenth page that has a box
 *   (or every `ATLAS_SCAN_PAGE_STEP`th); and it is printed how many boxes come out elsewhere when
 *   each page is rendered only once.
 * - `ATLAS_SCAN_BOOKS=<book>,<book>`: each book named is scanned whole with the plugin's recogniser, as
 *   the plugin scans it, and the time it took and what was read are printed. `ATLAS_SCAN_WRITE=1`
 *   then writes the book's boxes and edge runs (`<book>.ocr.json`, `<book>.edges.json`): this is
 *   how the caches are made. `ATLAS_SCAN_LOOKS=0` scans without second looks,
 *   `ATLAS_SCAN_RENDER_ONCE=1` renders each page once (and writes nothing).
 * - `ATLAS_SCAN_TOP_UP=<book>,<book>`: after a change to what the reader asks second looks for, only the
 *   pages whose boxes ask for a look the cache lacks are scanned again, and the looks they lacked
 *   added to their boxes in `<book>.ocr.json`. Everything but the looks must come out as cached. The
 *   looks the cache held stay as they were, so a reader that asked for them still reads as before.
 */

const PAGE_STEP = Number(process.env.ATLAS_SCAN_PAGE_STEP ?? 10);
const ASKED = (process.env.ATLAS_SCAN_BOOKS ?? '').split(',').filter(isBook);
const TOP_UP = (process.env.ATLAS_SCAN_TOP_UP ?? '').split(',').filter(isBook);
/**
 * A box found in a picture averaged down from the page lies within `BOX_SLACK` of its pixels from
 * the one found in a picture rendered small, but for some: the top and bottom of a box are told
 * from single rows of pixels, and no more than `MOVED_SHARE` of the boxes may come out elsewhere.
 */
const BOX_SLACK = 2;
const MOVED_SHARE = 0.08;

/** The furthest any side of one rectangle lies from the same side of the other. */
function furthestSide(a: Rect, b: Rect): number {
  return Math.max(Math.abs(a.x0 - b.x0), Math.abs(a.y0 - b.y0), Math.abs(a.x1 - b.x1), Math.abs(a.y1 - b.y1));
}

function lookKey(look: ScanLook): string {
  return `${look.kind ?? ''}:${look.rect.x0},${look.rect.y0},${look.rect.x1},${look.rect.y1}`;
}

/** A cached box with the looks a fresh scan of it took that the cache lacked. */
function withLooksAdded(box: ScanBox, fresh: ScanBox): ScanBox {
  return {
    ...box,
    parts: box.parts.map((part, at) => {
      const held = new Set((part.looks ?? []).map(lookKey));
      const more = (fresh.parts[at]?.looks ?? []).filter((look) => !held.has(lookKey(look)));
      return more.length ? { ...part, looks: [...(part.looks ?? []), ...more] } : part;
    }),
  };
}

/** A page's edge runs as the caches keep them: upright ones with their kind, level ones without. */
function kept(edges: PageEdges): { vertical: unknown[]; horizontal: Rect[] } {
  const plain = ({ x0, y0, x1, y1 }: Rect): Rect => ({ x0, y0, x1, y1 });
  return { vertical: edges.vertical.map((run) => ({ ...plain(run), kind: run.kind })), horizontal: edges.horizontal.map(plain) };
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(0)} s`;
}

describe.skipIf(!hasCaches || !hasPdfs)('scanned books of the local corpus, rendered', () => {
  it.skipIf(ASKED.length > 0 || TOP_UP.length > 0).each(BOOKS)('%s: rendered pages give the cached edge runs and boxes', async (book) => {
    const { boxes, layers } = cachedBook(book);
    const edgesOf = bookEdges(book);
    const usual = bookWidths(layers, edgesOf);
    const sampled = new Set([...new Set(boxes.map((box) => box.page))].filter((_, index) => index % PAGE_STEP === 0));
    const pdf = await openMupdfScanSource(path.join(PDF_DIR, `${book}.pdf`));
    // nothing is recognised here, so every frame no anchor claimed is dropped: the anchored boxes stay, without what they run on in
    const ocr: OcrEngine = { recognise: () => Promise.resolve([]) };
    const wanted = boxes.filter((box) => sampled.has(box.page) && !box.unanchored).map((box) => ({ ...box, parts: box.parts.filter((part) => !part.continued) }));
    const placed = (box: ScanBox): unknown => ({ page: box.page, rect: box.rect, parts: box.parts.map((part) => ({ role: part.role, rect: part.rect, layer: part.layer.map((word) => word.text) })) });
    const rendered: string[] = [];
    try {
      const source: ScanSource = {
        ...pdf,
        layerLines: (page) => (sampled.has(page) ? pdf.layerLines(page) : Promise.resolve([])),
        renderGray: async (page, width) => {
          rendered.push(`${page}@${width}`);
          const image = await pdf.renderGray(page, width);
          const cachedEdges = edgesOf(page);
          if (width === EDGE_RASTER_WIDTH && cachedEdges) expect(kept(pageEdges(image, image.width / pdf.pageSize(page).width))).toEqual(kept(cachedEdges));
          return image;
        },
      };
      const found: ScanBox[] = [];
      for await (const box of scanBoxes(source, ocr, { usualWidths: usual })) found.push(box);
      expect(found.map(placed)).toEqual(wanted.map(placed));
      const twice = rendered.length;
      // each page rendered once, its boxes found in a picture averaged from the large one: most boxes are the same, a few are not
      const once: ScanBox[] = [];
      for await (const box of scanBoxes(source, ocr, { usualWidths: usual, renderOnce: true })) once.push(box);
      expect(rendered.slice(twice).every((picture) => picture.endsWith(`@${OCR_RASTER_WIDTH}`))).toBe(true);
      const perEdgePixel = OCR_RASTER_WIDTH / EDGE_RASTER_WIDTH;
      const twins = wanted.map((box) => ({ box, twin: once.find((other) => other.page === box.page && furthestSide(other.rect, box.rect) / perEdgePixel <= BOX_SLACK + 0.5) }));
      const moved = twins.filter(({ twin }) => !twin).map(({ box }) => {
        const nearest = Math.min(...once.filter((other) => other.page === box.page).map((other) => furthestSide(other.rect, box.rect) / perEdgePixel));
        return `page ${box.page} by ${Number.isFinite(nearest) ? `${nearest.toFixed(0)} px` : 'being lost'}`;
      });
      console.log(`${book}: ${sampled.size} pages rendered; ${found.length} boxes as cached. Rendered once each: ${once.length} boxes, ${wanted.length - moved.length} of the ${wanted.length} cached ones within ${BOX_SLACK} px (at ${EDGE_RASTER_WIDTH} px); elsewhere: ${moved.join(', ') || 'none'}`);
      expect(moved.length).toBeLessThanOrEqual(Math.ceil(wanted.length * MOVED_SHARE));
    } finally {
      pdf.close();
    }
  }, 3_600_000);

  it.skipIf(TOP_UP.length === 0).each(TOP_UP)('%s: the pages that lack second looks are scanned again', async (book) => {
    const { boxes, layers, vocabulary } = cachedBook(book);
    const usual = bookWidths(layers, bookEdges(book));
    const asksMore = (box: ScanBox): boolean => readStatblock(box.parts, pageContext(vocabulary.get(box.page) ?? new Map<string, number>())).wanted.length > 0;
    const lacking = new Set(boxes.filter(asksMore).map((box) => box.page));
    if (!lacking.size) {
      console.log(`${book}: the cache holds every look`);
      return;
    }
    const pdf = await openMupdfScanSource(path.join(PDF_DIR, `${book}.pdf`));
    const ocr = await createNodeOcrEngine();
    const again: ScanBox[] = [];
    try {
      const source: ScanSource = { ...pdf, layerLines: (page) => (lacking.has(page) ? pdf.layerLines(page) : Promise.resolve([])) };
      for await (const box of scanBoxes(source, ocr, { usualWidths: usual })) again.push(box);
    } finally {
      await ocr.dispose();
      pdf.close();
    }
    const withoutLooks = (box: ScanBox): unknown => ({ ...box, parts: box.parts.map(({ looks: _looks, ...part }) => part) });
    expect(again.map(withoutLooks)).toEqual(boxes.filter((box) => lacking.has(box.page)).map(withoutLooks));
    const fresh = [...again];
    const merged = boxes.map((box) => (lacking.has(box.page) ? withLooksAdded(box, fresh.shift() ?? box) : box));
    expect(merged.filter(asksMore)).toEqual([]);
    console.log(`${book}: ${lacking.size} pages scanned again; second looks ${JSON.stringify(looksOf(boxes).kinds)} before, ${JSON.stringify(looksOf(merged).kinds)} now`);
    // other worktrees read the cache meanwhile: they see the old file or the new one whole
    writeFileSync(cached(`${book}.ocr.json.new`), cachedBoxesText(merged));
    renameSync(cached(`${book}.ocr.json.new`), cached(`${book}.ocr.json`));
  }, 3_600_000);

  it.skipIf(ASKED.length === 0).each(ASKED)('%s is scanned whole and read, in the time printed', async (book) => {
    const renderOnce = process.env.ATLAS_SCAN_RENDER_ONCE === '1';
    const withLooks = process.env.ATLAS_SCAN_LOOKS !== '0';
    const pdf = await openMupdfScanSource(path.join(PDF_DIR, `${book}.pdf`));
    const ocr = await createNodeOcrEngine();
    const found: ScanBox[] = [];
    // PDF and recogniser both do their work in this thread before they answer: the time each call takes to return is the time it worked
    const spent = { small: 0, large: 0, recognising: 0, bands: 0, looking: 0, reading: 0, pictures: 0 };
    const timed = <Result>(key: 'small' | 'large' | 'recognising' | 'looking' | 'reading', work: () => Promise<Result>): Promise<Result> => {
      const from = performance.now();
      try {
        return work();
      } finally {
        spent[key] += performance.now() - from;
      }
    };
    // the edge runs of every page that was looked at, as the scan itself found them in its small picture
    const edges: (CachedEdges | null)[] = Array.from({ length: pdf.pageCount() }, () => null);
    const source: ScanSource = {
      ...pdf,
      renderGray: async (page, width) => {
        const image = await timed(width === OCR_RASTER_WIDTH ? 'large' : 'small', () => pdf.renderGray(page, width));
        if (width === EDGE_RASTER_WIDTH) edges[page] = cachedEdgesOf(pageEdges(image, image.width / pdf.pageSize(page).width), page);
        return image;
      },
    };
    const counting: OcrEngine = {
      recognise: (image) => {
        spent.bands++;
        return timed('recognising', () => ocr.recognise(image));
      },
      ...(withLooks ? {
        recogniseDigits: (image) => {
          spent.pictures++;
          return timed('looking', () => ocr.recogniseDigits(image));
        },
        recogniseLine: (image) => {
          spent.pictures++;
          return timed('reading', () => ocr.recogniseLine(image));
        },
      } : {}),
    };
    const started = performance.now();
    try {
      for await (const box of scanBoxes(source, counting, { pagesInFlight: 4, renderOnce })) found.push(box);
      const scanned = performance.now() - started;
      const { statblocks } = await readKeptBoxes(found, pdf);
      const looks = looksOf(found);
      console.log(`${book}: ${pdf.pageCount()} pages scanned in ${seconds(scanned)} with four pages in flight${renderOnce ? ', each rendered once' : ''}, PDF and one recogniser in this thread: ${found.length} boxes; ${spent.bands} bands recognised in ${seconds(spent.recognising)}, ${looks.taken} second looks (${looks.read} read something; ${JSON.stringify(looks.kinds)}) of ${spent.pictures} pictures: ${(spent.looking / 1000).toFixed(1)} s at numbers, ${(spent.reading / 1000).toFixed(1)} s at text; large pictures ${seconds(spent.large)}, small pictures ${seconds(spent.small)}`);
      const { clear, families } = doubtSummary(statblocks);
      console.log(`${book}: ${statblocks.length} statblocks read, ${clear} without a doubt; statblocks per doubt family ${JSON.stringify(families)}`);
      if (book === SCORED && existsSync(GOLDEN)) {
        const score = scoreAgainstGolden(statblocks, noteTruth(monsterTruth(JSON.parse(readFileSync(GOLDEN, 'utf8')) as Golden)));
        console.log(`${book}: matched truth ${score.matched}/${score.truths}; fields ${score.fieldsRight}/${score.fields} = ${(100 * score.fieldsRight / score.fields).toFixed(2)}%; statblocks wholly right ${score.whollyRight}/${score.matched}`);
      }
      expect(found.length).toBeGreaterThan(0);
      if (process.env.ATLAS_SCAN_WRITE === '1' && !renderOnce) {
        writeFileSync(cached(`${book}.ocr.json`), cachedBoxesText(found));
        writeFileSync(cached(`${book}.edges.json`), JSON.stringify(edges));
      }
    } finally {
      await ocr.dispose();
      pdf.close();
    }
  }, 7_200_000);
});
