import { createOcrPool, defaultOcrPoolSize } from '../scan/ocr/createOcrPool';
import { scanBoxes, type ScanOptions, type ScanSource } from '../scan/scanBook';
import { scanBoxAt } from '../scan/scanBoxAt';
import type { Rect, ScanBox } from '../scan/scanTypes';

/**
 * What finds a scanned book's statblock boxes and recognises them, for the scan reader: Tesseract
 * over the rendered pages in the plugin. The reader reads every box it hands on, so the corpus can
 * hand it boxes recognised once and kept, and score what the reader makes of them.
 */
export interface BoxScanner {
  /** Every box of the book in reading order, as `scanBoxes` finds them; the scanner reads each page's text layer through `source`. */
  scan(source: ScanSource, options: ScanOptions): AsyncIterable<ScanBox>;
  /** The box drawn at `rect` (page units) on a zero-based page, as `scanBoxAt` reads it. */
  scanAt(source: ScanSource, page: number, rect: Rect, signal: AbortSignal): Promise<ScanBox | null>;
}

/** Recognisers for one box: its header and two columns are read at once. */
const BOX_RECOGNISERS = 3;

export function tesseractBoxScanner(): BoxScanner {
  return {
    async *scan(source, options) {
      // As many pages under way as there are recognisers: a page waits on one or two of them, so fewer pages leave recognisers idle.
      const size = defaultOcrPoolSize();
      const ocr = createOcrPool(size);
      try {
        yield* scanBoxes(source, ocr, { ...options, pagesInFlight: size });
      } finally {
        await ocr.dispose().catch(() => undefined);
      }
    },
    async scanAt(source, page, rect, signal) {
      const ocr = createOcrPool(Math.min(BOX_RECOGNISERS, defaultOcrPoolSize()));
      try {
        return await scanBoxAt(source, ocr, page, rect, signal);
      } finally {
        await ocr.dispose().catch(() => undefined);
      }
    },
  };
}
