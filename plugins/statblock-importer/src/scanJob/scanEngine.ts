import { pageVocabulary, readBook, type BoxRecord, type ScanSource } from '../scan/scanBook';
import type { ScanBox, WordCounts } from '../scan/scanTypes';
import { layerWordCounts } from '../scan/vocabulary';
import type { BoxScanner } from './boxScanner';
import { parseDoubt } from './doubtKind';
import { regionsOf } from './fieldRegions';
import { fiveEValues, FIVE_E_TEMPLATE_ID } from './fiveEValues';
import type { ReadStatblock } from './scanJobTypes';
import type { BoxReading, ReaderStamp, ReadingCheckpoint, ScanStatblockReader } from './reading/statblockReader';

/**
 * The reader of scanned pages as a scan job drives it: the one place that joins the job to the
 * box scanner and the statblock reader (`src/scan`). Boxes are found and recognised page by page in
 * the window's thread, which only waits (the PDF worker renders, the recogniser's workers read);
 * each page's statblocks are read at once so their names show, and the whole book is read again at
 * the end, when every page's words are known. A box drawn by hand is read alone, with the words of
 * the pages around it.
 */

/** The reader's version, kept with each reading it made. */
const READER_VERSION = 2;
const STAMP: ReaderStamp = { reader: 'scan', version: READER_VERSION };

function readingOf(record: BoxRecord): BoxReading {
  const fields = fiveEValues(record.fields);
  const regions = regionsOf(record.places, record.box.scale, fields);
  return { fields, doubts: record.flags.map(parseDoubt), ...(regions ? { regions } : {}) };
}

function statblockOf(record: BoxRecord, id: string): ReadStatblock {
  const { box } = record;
  const scale = box.scale > 0 ? box.scale : 1;
  const further = box.parts.filter((part) => part.continued).map((part) => part.rect);
  const continuation = further.length > 0
    ? { continuation: [Math.min(...further.map((rect) => rect.x0)) / scale, Math.min(...further.map((rect) => rect.y0)) / scale, Math.max(...further.map((rect) => rect.x1)) / scale, Math.max(...further.map((rect) => rect.y1)) / scale] as const }
    : {};
  return { id, page: box.page, rect: [box.rect.x0 / scale, box.rect.y0 / scale, box.rect.x1 / scale, box.rect.y1 / scale], ...continuation, ...readingOf(record) };
}

export function createScanReader(scanner: BoxScanner): ScanStatblockReader {
  return {
    version: READER_VERSION,
    template: FIVE_E_TEMPLATE_ID,
    async read(pages, signal, progress, from) {
      const vocabulary = new Map<number, WordCounts>(from?.vocabulary.map(([page, words]) => [page, new Map(words)]));
      const source: ScanSource = {
        ...pages,
        // Every page's layer passes here once: its words are kept for reading the names.
        layerLines: async (page) => {
          const lines = await pages.layerLines(page);
          vocabulary.set(page, layerWordCounts(lines.map((line) => line.text)));
          return lines;
        },
      };
      const boxes: ScanBox[] = [...(from?.boxes ?? [])];
      const checkpoint = (nextPage: number, widths: readonly number[], count: number): ReadingCheckpoint => ({
        nextPage,
        boxes: boxes.slice(0, count),
        vocabulary: [...vocabulary].filter(([page]) => page < nextPage).map(([page, words]) => [page, [...words]]),
        widths,
      });
      let complete = false;
      try {
        for await (const box of scanner.scan(source, {
          signal,
          onPage: (page) => progress.onPage(page),
          ...(from ? { from: { page: from.nextPage, widths: from.widths } } : {}),
          onPageDone: (page, widths) => {
            const count = boxes.length;
            progress.onPageDone?.(() => checkpoint(page + 1, widths, count));
          },
        })) {
          boxes.push(box);
          const onPage = boxes.filter((other) => other.page === box.page);
          progress.onFound(box.page, readBook(onPage, vocabulary).map((record, index) => statblockOf(record, `page-${box.page}-${index}`)));
        }
        complete = true;
      } catch (error: unknown) {
        // Stopping ends the search for boxes by throwing; what was found is still read.
        if (!signal.aborted) throw error;
      }
      return { reader: STAMP, template: FIVE_E_TEMPLATE_ID, statblocks: readBook(boxes, vocabulary).map((record, index) => statblockOf(record, `statblock-${index}`)), complete };
    },
    async readBox(pages, page, [x0, y0, x1, y1], signal) {
      const box = await scanner.scanAt(pages, page, { x0, y0, x1, y1 }, signal);
      const [record] = box ? readBook([box], await pageVocabulary(pages, [box])) : [];
      return record ? readingOf(record) : { fields: {}, doubts: [] };
    },
  };
}
