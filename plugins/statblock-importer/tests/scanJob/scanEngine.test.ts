import { describe, expect, it } from 'vitest';
import { scanBoxes } from '../../src/scan/scanBook';
import { scanBoxAt } from '../../src/scan/scanBoxAt';
import type { OcrLine } from '../../src/scan/scanTypes';
import type { BoxScanner } from '../../src/scanJob/boxScanner';
import { createScanReader } from '../../src/scanJob/scanEngine';
import type { ReaderPages, ReadingCheckpoint, ReaderProgress } from '../../src/scanJob/reading/statblockReader';
import { BOX, drawnBook, sameLineEngine, type DrawnPage } from '../scan/scanPages';

const LINE: OcrLine = { text: 'AC 15', x0: 20, y0: 30, x1: 120, y1: 60, baseline: 58, words: [{ text: 'AC', confidence: 96, x0: 20, y0: 30, x1: 60, y1: 60 }, { text: '15', confidence: 93, x0: 80, y0: 32, x1: 120, y1: 60 }] };

/** The plugin's box search over the drawn pages, with a recogniser that reads the same line in every band. */
const SCANNER: BoxScanner = {
  scan: (source, options) => scanBoxes(source, { ...sameLineEngine(LINE), recogniseDigits: () => Promise.resolve(''), recogniseLine: () => Promise.resolve('') }, { ...options, pagesInFlight: 2 }),
  scanAt: (source, page, rect, signal) => scanBoxAt(source, sameLineEngine(LINE), page, rect, signal),
};

const STATBLOCK: DrawnPage = { frames: [BOX] };
const BOOK = [STATBLOCK, { frames: [] }, STATBLOCK, STATBLOCK];

/** The book's pages as a job hands them in: the scan reader asks nothing of the worker. */
function pagesOf(book: readonly DrawnPage[]): ReaderPages {
  return { ...drawnBook(book, false).source, worker: { call: () => Promise.reject(new Error('The scan reader asks the worker nothing.')) }, skipped: [] };
}

function progress(pages: number[], checkpoints: (() => ReadingCheckpoint)[] = []): ReaderProgress {
  return { onPage: (page) => pages.push(page), onFound: () => undefined, onPageDone: (checkpoint) => checkpoints.push(checkpoint) };
}

describe('the scan reader going on from a checkpoint', () => {
  it('reads only the pages after it, and ends with what the whole reading ends with', async () => {
    const reader = createScanReader(SCANNER);
    const checkpoints: (() => ReadingCheckpoint)[] = [];
    const whole = await reader.read(pagesOf(BOOK), new AbortController().signal, progress([], checkpoints), null);
    expect(checkpoints.map((checkpoint) => checkpoint().nextPage)).toEqual([1, 2, 3, 4]);
    // kept as a file and read back
    const kept = JSON.parse(JSON.stringify(checkpoints[1]?.())) as ReadingCheckpoint;
    expect(kept.boxes.map((box) => box.page)).toEqual([0]);
    expect(kept.vocabulary.map(([page]) => page)).toEqual([0, 1]);

    const visited: number[] = [];
    const resumed = await reader.read(pagesOf(BOOK), new AbortController().signal, progress(visited), kept);
    expect(visited).toEqual([2, 3]);
    expect(resumed).toEqual(whole);
    expect(whole.statblocks.map((statblock) => statblock.page)).toEqual([0, 2, 3]);
  });
});
