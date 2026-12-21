import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { anchorsOf } from '../../src/scan/anchors';
import { attachContinuations, type ScannedFrame } from '../../src/scan/continuations';
import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import { layerWordsIn } from '../../src/scan/layerWords';
import { boxesAround, inReadingOrder, usualWidths, type PageBox } from '../../src/scan/pixels/boxAround';
import { scaled } from '../../src/scan/rects';
import { OCR_RASTER_WIDTH } from '../../src/scan/scanBook';
import type { LayerWord, Rect, ScanBox } from '../../src/scan/scanTypes';
import { bookContext, pageContext } from '../../src/scan/vocabulary';
import { keyOf, monsterTruth, scoreAgainstGolden } from '../scan/goldenScore';
import type { Golden } from './corpusBooks';
import { classTotals, errorsOfOurs, knownDifferences } from './knownDifferences';
import { bookEdges, bookWidths, BOOKS, cachedBook, GOLDEN, hasCaches, looksOf, NAMED, namesTruth, reached, SCORED } from './scanCorpus';
import { doubtSummary, noteKnown, noteTruth, placedValues, readCachedBook } from './scanReading';

/**
 * The scanned books of the local corpus, read by the scan reader from the boxes a whole scan of each
 * found and recognised (`scanCorpus.ts`; `scanPdf.corpus.test.ts` makes them). Without the caches
 * these tests are skipped.
 *
 * The reader's outcome for each book is held to the numbers it reached, and a count of its doubts by
 * family is printed, so a change to the reader can be judged from this test's output alone. The
 * scored book's values are held to the truth in the shapes a note holds them in.
 */

/**
 * The text layers are cached with their places rounded to a tenth of a page unit, the boxes with the
 * layer's words as the book itself places them: the two lie this far apart at most, in page units.
 */
const LAYER_ROUNDING = 0.06;

/** The furthest any side of a word lies from the same side of its twin. */
function furthestApart(words: readonly LayerWord[], twins: readonly LayerWord[]): number {
  return Math.max(0, ...words.map((word, index) => {
    const twin = twins[index] ?? word;
    return Math.max(Math.abs(word.x0 - twin.x0), Math.abs(word.y0 - twin.y0), Math.abs(word.x1 - twin.x1), Math.abs(word.y1 - twin.y1));
  }));
}

function sameRect(a: Rect, b: Rect): boolean {
  return a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1;
}

function isWithin(inner: Rect, outer: Rect): boolean {
  return inner.x0 >= outer.x0 && inner.y0 >= outer.y0 && inner.x1 <= outer.x1 && inner.y1 <= outer.y1;
}

describe.skipIf(!hasCaches)('scanned books of the local corpus', () => {
  it.each(BOOKS)('%s reads as many statblocks, as many without a doubt, and places as many values as it reached', async (book) => {
    const { statblocks } = await readCachedBook(book);
    const { clear, families } = doubtSummary(statblocks);
    const { placed, values } = placedValues(statblocks);
    const looks = looksOf(cachedBook(book).boxes);
    console.log(`${book}: ${statblocks.length} statblocks read, ${clear} without a doubt; statblocks per doubt family ${JSON.stringify(families)}; ${placed}/${values} values placed on the page; ${looks.taken} second looks ${JSON.stringify(looks.kinds)}, ${looks.read} of which read something`);
    const bar = reached(book);
    expect(bar, `${book}: scan-lab/reached.reader.json names no numbers for it`).toBeDefined();
    expect(statblocks.length).toBeGreaterThanOrEqual(bar?.read ?? 0);
    expect(clear).toBeGreaterThanOrEqual(bar?.unflagged ?? 0);
    expect(placed / values).toBeGreaterThanOrEqual(bar?.placed ?? 0);
  });

  it.each(BOOKS)('%s: the cache holds every second look the reader asks for', (book) => {
    // a reader that asks about other places than the scan that made the cache did would read those places as never looked at: then the book is to be scanned again
    const { boxes, vocabulary } = cachedBook(book);
    // as the scan asks, knowing the page's own words, and as the reading of the whole book asks, which knows more and must ask for no more
    const whileScanning = boxes.filter((box) => readStatblock(box.parts, pageContext(vocabulary.get(box.page) ?? new Map<string, number>())).wanted.length > 0);
    expect(whileScanning.map((box) => box.page)).toEqual([]);
    const contextFor = bookContext(boxes, vocabulary);
    const atTheEnd = boxes.filter((box) => readStatblock(box.parts, contextFor(box)).wanted.length > 0);
    expect(atTheEnd.map((box) => box.page)).toEqual([]);
  });

  it.skipIf(!existsSync(GOLDEN) || SCORED === '')('the scored book reads against the SRD as it reached, in the values notes hold', async () => {
    const bar = reached(SCORED)?.truth;
    if (!bar) return;
    const { statblocks } = await readCachedBook(SCORED);
    const truth = monsterTruth(JSON.parse(readFileSync(GOLDEN, 'utf8')) as Golden);
    const score = scoreAgainstGolden(statblocks, noteTruth(truth));
    const share = score.fieldsRight / score.fields;
    console.log(`${SCORED}: matched truth ${score.matched}/${score.truths}, no truth ${score.unknown}; fields ${score.fieldsRight}/${score.fields} = ${(100 * share).toFixed(2)}%; statblocks wholly right ${score.whollyRight}/${score.matched}`);
    console.log(`${SCORED}: wrong per field ${JSON.stringify(score.wrong)}`);
    // the truth is another printing's: where the book is known to print something else, a field that reads so is no error of ours
    const known = noteKnown(knownDifferences(SCORED), truth);
    if (known) {
      const ours = errorsOfOurs(score.differences, known, statblocks);
      const counted = ours.filter((difference) => !difference.field.includes('#'));
      const clean = score.matched - new Set(ours.map((difference) => difference.statblock)).size;
      // a value read wrong in a statblock without a doubt reaches a note unchecked
      const doubted = new Set(statblocks.filter((statblock) => statblock.doubts.length > 0).map((statblock) => keyOf(statblock.fields.name)));
      const unseen = counted.filter((difference) => !doubted.has(keyOf(difference.statblock)));
      console.log(`${SCORED}: errors of ours by the known differences ${counted.length}/${score.fields} fields = ${(100 * (1 - counted.length / score.fields)).toFixed(2)}% right (${ours.length} with the counts of entries), ${unseen.length} of them in statblocks without a doubt; statblocks without an error of ours ${clean}/${score.matched}; differences by class ${JSON.stringify(classTotals(score.differences, known))}`);
      expect(counted.length).toBeLessThanOrEqual(bar.errorsOfOurs);
      expect(unseen.map((difference) => `${difference.statblock} ${difference.field}`)).toEqual([]);
    }
    expect(score.matched).toBeGreaterThanOrEqual(bar.matched);
    expect(share).toBeGreaterThanOrEqual(bar.fieldShare);
    expect(score.whollyRight).toBeGreaterThanOrEqual(bar.whollyRight);
  });

  it.each(NAMED)('%s reads as many printed names as it reached', async (book) => {
    const { statblocks } = await readCachedBook(book);
    const truth = namesTruth(book);
    // a page's statblocks meet its printed names in reading order: one the reader missed or found in excess shifts only its own page
    const pages = new Set([...statblocks.map((statblock) => statblock.page), ...truth.map((printed) => printed.page)]);
    const wrong: string[] = [];
    let right = 0;
    for (const page of [...pages].sort((a, b) => a - b)) {
      const read = statblocks.filter((statblock) => statblock.page === page).map((statblock) => statblock.fields.name);
      const printed = truth.filter((each) => each.page === page).map((each) => each.name);
      for (let at = 0; at < Math.max(read.length, printed.length); at++) {
        if (printed[at] !== undefined && keyOf(read[at]) === keyOf(printed[at])) right++;
        else wrong.push(`page ${page}: ${JSON.stringify(read[at] ?? null)} for ${JSON.stringify(printed[at] ?? null)}`);
      }
    }
    console.log(`${book}: ${right}/${truth.length} printed names read; wrong: ${wrong.join('; ') || 'none'}`);
    const bar = reached(book)?.names;
    expect(bar, `${book}: scan-lab/reached.reader.json names no names bar for it`).toBeDefined();
    expect(right).toBeGreaterThanOrEqual(bar?.right ?? 0);
  });

  it.each(BOOKS)('%s: the cached edge runs and text layer give the cached boxes, frames and layer words', (book) => {
    const { boxes, pages, layers } = cachedBook(book);
    const edgesOf = bookEdges(book);
    const usual = bookWidths(layers, edgesOf);
    const rebuilt: ScanBox[] = [];
    let dropped = 0;
    layers.forEach((lines, page) => {
      const edges = edgesOf(page);
      if (!edges) return;
      const onPage = boxes.filter((box) => box.page === page);
      const frames = inReadingOrder(boxesAround(anchorsOf(lines, edges.scale), edges, usual), edges.width).map((found): ScannedFrame => {
        const rect = scaled(found, OCR_RASTER_WIDTH / edges.width);
        const twin = onPage.find((box) => sameRect(box.rect, rect) && (box.unanchored === true) === found.continuation);
        // what was recognised in a frame the caches keep where it went: as a box of its own, or as further columns of its statblock
        const carried = onPage.flatMap((box) => box.parts.filter((part) => part.continued && isWithin(part.rect, rect))).map(({ continued: _continued, ...part }) => part);
        if (found.continuation && !twin && !carried.length) dropped++;
        const parts = twin ? twin.parts.filter((part) => !part.continued) : carried;
        return { page, rect, scale: OCR_RASTER_WIDTH / (pages[page]?.w ?? 1), parts, continuation: found.continuation };
      });
      rebuilt.push(...attachContinuations(frames));
    });
    const placed = (box: ScanBox): unknown => ({ page: box.page, rect: box.rect, unanchored: box.unanchored, parts: box.parts.map((part) => [part.rect, part.continued]) });
    expect(rebuilt.map(placed)).toEqual(boxes.map(placed));
    expect(rebuilt).toEqual(boxes);
    let words = 0;
    for (const box of boxes) {
      for (const part of box.parts) {
        const again = layerWordsIn(layers[box.page] ?? [], part.rect, box.scale);
        expect(again.map((word) => word.text)).toEqual(part.layer.map((word) => word.text));
        expect(furthestApart(again, part.layer)).toBeLessThanOrEqual(LAYER_ROUNDING * box.scale);
        words += part.layer.length;
      }
    }
    // a scan learns the usual widths page by page: where that finds other boxes than knowing them from the whole book
    const soFar: number[] = [];
    const learning: number[] = [];
    layers.forEach((lines, page) => {
      const edges = edgesOf(page);
      if (!edges) return;
      const anchors = anchorsOf(lines, edges.scale);
      soFar.push(...boxesAround(anchors, edges).filter((box) => !box.continuation).map((box) => box.x1 - box.x0));
      const place = (found: readonly PageBox[]): string => JSON.stringify(found.map(({ x0, y0, x1, y1, continuation }) => [x0, y0, x1, y1, continuation]));
      if (place(boxesAround(anchors, edges, usualWidths(soFar))) !== place(boxesAround(anchors, edges, usual))) learning.push(page);
    });
    const hosts = boxes.filter((box) => box.parts.some((part) => part.continued)).length;
    const unanchored = boxes.filter((box) => box.unanchored).length;
    console.log(`${book}: usual widths ${usual.join(', ')}; ${rebuilt.length} boxes found again from the cached edge runs (${unanchored} by their frame alone, ${hosts} running on in a second frame, ${dropped} frames dropped), ${words} layer words cut out alike; pages whose boxes differ while the widths are still being learnt: ${learning.join(', ') || 'none'}`);
  });
});
