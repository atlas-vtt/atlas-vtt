import { describe, expect, it } from 'vitest';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { plainDoubt } from '../../src/scanJob/doubtKind';
import { readingRoute, routedReader, type ScanRecognition } from '../../src/scanJob/reading/readingRoute';
import type { ReaderProgress, ReadingCheckpoint, ReadingOutcome, StatblockReaders, TextStatblockReader } from '../../src/scanJob/reading/statblockReader';
import type { OcrTextJson } from '../../src/textReader/ocr/ocrText';
import type { PageDrawer } from '../../src/textReader/ocr/readOcrPage';
import { createTextReader } from '../../src/scanJob/text/textReader';
import { info } from '../support/jobFixtures';
import { scanInfo } from './scanJobFixtures';
import { fiveEBook, layoutDBook, proseBook, scanStandIn, textPages, type ScanAsked } from './textBooks';

const TEXT = createTextReader({ templates: () => Promise.resolve(templatesFrom([])), profiles: () => Promise.resolve(BUILT_IN_PROFILES) });
const PROGRESS: ReaderProgress = { onPage: () => undefined, onFound: () => undefined };

/** A text reader that notes it was asked, and knows no layout. */
function textAsked(asked: { reads: number }): TextStatblockReader {
  return {
    version: 1,
    read: () => {
      asked.reads++;
      return Promise.resolve(null);
    },
    teach: () => Promise.reject(new Error('This reader teaches nothing.')),
  };
}

const RECOGNISED = '{"version":3,"pages":[]}' as OcrTextJson;
const OUTCOME: ReadingOutcome = { reader: { reader: 'text', version: 3 }, template: 'builtin:cairn-creature', statblocks: [], complete: true };

/** A text reader that notes the recognition it was handed, and reads `read` or teaches nothing. */
function textHearing(heard: { ocr: unknown[] }, read: ReadingOutcome | null): TextStatblockReader {
  return {
    version: 3,
    read: (_pages, _signal, _progress, _only, ocr) => {
      heard.ocr.push(ocr);
      return Promise.resolve(read);
    },
    teach: (_pages, _teaching, _signal, _only, ocr) => {
      heard.ocr.push(ocr);
      return Promise.resolve({ learning: { candidates: [], next: null, settled: false }, fixes: [], values: { check: null, toCheck: 0, unsure: [] }, read: { template: null, statblocks: [] }, skipped: [] } as never);
    },
  };
}

/** A recognition that recognises to `done` (`null`: stopped or failed), drawing the first page; `during` runs while it recognises. */
function recognitionStandIn(done: OcrTextJson | null, during: () => void = () => undefined): ScanRecognition & { done: OcrTextJson | null; stopped: boolean } {
  const stand = {
    done,
    stopped: false,
    start: async (draw: PageDrawer): Promise<OcrTextJson | null> => {
      await draw(0, 100);
      during();
      return stand.done;
    },
    stop: () => {
      stand.stopped = true;
    },
    json: () => stand.done,
  };
  return stand;
}

function readers(asked: ScanAsked, text: TextStatblockReader = TEXT): StatblockReaders {
  return { scan: scanStandIn(asked), text };
}

describe('the route of a book', () => {
  it('gives a book of scanned pages to the scan reader, whose outcome says it read the book', async () => {
    const route = readingRoute(scanInfo(4));
    expect(route).toEqual({ kind: 'scan' });
    const asked: ScanAsked = { reads: [], boxes: [] };
    const text = { reads: 0 };
    const { pages } = await textPages((await layoutDBook()).bytes);
    const outcome = await routedReader('scan', readers(asked, textAsked(text))).read(pages, new AbortController().signal, PROGRESS, null, null);
    expect([outcome.reader, asked.reads, text.reads]).toEqual([{ reader: 'scan', version: 1 }, [null], 0]);
  });

  it('gives a book with text to the text reader, which reads one no profile knows by the rules alone, and to no other where its text holds no statblock: a text book is never a scan for want of one', async () => {
    expect(readingRoute(info(4))).toEqual({ kind: 'text' });
    const known: ScanAsked = { reads: [], boxes: [] };
    const read = await routedReader('text', readers(known)).read((await textPages((await layoutDBook()).bytes)).pages, new AbortController().signal, PROGRESS, null, null);
    expect([read.reader, read.template, known.reads]).toEqual([{ reader: 'text', version: 3 }, 'builtin:cairn-creature', []]);
    const unknown: ScanAsked = { reads: [], boxes: [] };
    const rules = await routedReader('text', readers(unknown)).read((await textPages((await fiveEBook()).bytes)).pages, new AbortController().signal, PROGRESS, null, null);
    expect([rules.reader, rules.statblocks.length, unknown.reads]).toEqual([{ reader: 'text', version: 3 }, 20, []]);
    const prose: ScanAsked = { reads: [], boxes: [] };
    const empty = await routedReader('text', readers(prose)).read((await textPages((await proseBook()).bytes)).pages, new AbortController().signal, PROGRESS, null, null);
    expect([empty, prose.reads]).toEqual([{ reader: { reader: 'text', version: 3 }, template: null, statblocks: [], complete: true }, []]);
  });

  it('teaches a book with text, and a scanned one only through our recogniser\'s reading of its pages, through the worker that holds it, on the lines its reading laid out', async () => {
    const asked: ScanAsked = { reads: [], boxes: [] };
    expect(routedReader('scan', readers(asked)).teach).toBeNull();
    const { pages } = await textPages((await fiveEBook()).bytes);
    const text = routedReader('text', readers(asked));
    const read = await text.read(pages, new AbortController().signal, PROGRESS, null, null);
    const [first] = read.statblocks;
    if (!first || !text.teach) throw new Error('The book was not read by its text.');
    const reply = await text.teach(pages, { version: 1, boxes: [{ parts: [{ page: first.page, rect: first.rect }] }], answers: [] }, new AbortController().signal, null);
    const named = (statblocks: readonly { readonly fields: { readonly name?: unknown } }[]): string[] => statblocks.map((statblock) => String(statblock.fields.name)).sort();
    expect(named(reply.read.statblocks)).toEqual(named(read.statblocks));
    expect(reply.learning.candidates.find((candidate) => candidate.certainty === 1)).toMatchObject({ parts: [{ page: first.page, rect: first.rect }] });
  });

  it('teaches a scanned book from its recognised pages once every page is recognised, never before', async () => {
    const heard: { ocr: unknown[] } = { ocr: [] };
    const recognition = recognitionStandIn(null);
    const scan = routedReader('scan', { scan: scanStandIn({ reads: [], boxes: [] }), text: textHearing(heard, null) }, recognition);
    const { pages } = await textPages((await layoutDBook()).bytes);
    const teaching = { version: 1, boxes: [], answers: [] } as const;
    await expect(scan.teach?.(pages, teaching, new AbortController().signal, null)).rejects.toThrow('could not be recognised');
    recognition.done = RECOGNISED;
    await scan.teach?.(pages, teaching, new AbortController().signal, null);
    expect(heard.ocr).toEqual([RECOGNISED]);
  });

  it('reads a scanned book in which the scan reader finds no statblock from its recognised pages, recognised on the reading\'s own drawings', async () => {
    const heard: { ocr: unknown[] } = { ocr: [] };
    const recognition = recognitionStandIn(RECOGNISED);
    const asked: ScanAsked = { reads: [], boxes: [] };
    const scan = routedReader('scan', { scan: scanStandIn(asked), text: textHearing(heard, OUTCOME) }, recognition);
    expect(scan.stamps).toEqual([{ reader: 'scan', version: 1 }, { reader: 'text', version: 3 }]);
    const drawn: number[] = [];
    const { pages } = await textPages((await layoutDBook()).bytes);
    const outcome = await scan.read({ ...pages, renderGray: (page, width) => {
      drawn.push(page);
      return Promise.resolve({ width, height: 1, data: new Uint8Array(width) });
    } }, new AbortController().signal, PROGRESS, null, null);
    expect([outcome, asked.reads, heard.ocr, drawn]).toEqual([OUTCOME, [null], [RECOGNISED], [0]]);
  });

  it('leaves a scanned book whose recognition was stopped with its reading to go on from, and fails it where the recognition failed', async () => {
    const read0 = (await textPages((await layoutDBook()).bytes)).pages;
    const pages = { ...read0, renderGray: (_page: number, width: number) => Promise.resolve({ width, height: 1, data: new Uint8Array(width) }) };
    const stop = new AbortController();
    const stopped = recognitionStandIn(null, () => stop.abort());
    const read = await routedReader('scan', { scan: scanStandIn({ reads: [], boxes: [] }), text: textHearing({ ocr: [] }, OUTCOME) }, stopped).read(pages, stop.signal, PROGRESS, null, null);
    expect([read.complete, read.reader, stopped.stopped]).toEqual([false, { reader: 'scan', version: 1 }, true]);
    const failed = routedReader('scan', { scan: scanStandIn({ reads: [], boxes: [] }), text: textHearing({ ocr: [] }, OUTCOME) }, recognitionStandIn(null));
    await expect(failed.read(pages, new AbortController().signal, PROGRESS, null, null)).rejects.toThrow('could not be recognised');
  });

  it('keeps a stopped reading of a scanned book as the scan reader\'s, and none of a book with text, which is read in one go', () => {
    const asked: ScanAsked = { reads: [], boxes: [] };
    expect(routedReader('scan', readers(asked))).toMatchObject({ stamps: [{ reader: 'scan', version: 1 }], partial: { reader: { reader: 'scan', version: 1 }, template: 'builtin:5e-2024-monster' } });
    expect(routedReader('text', readers(asked))).toMatchObject({ stamps: [{ reader: 'text', version: 3 }], partial: null });
  });

  it('reads a box by itself with the scan reader on a scanned book alone', async () => {
    const { pages } = await textPages((await layoutDBook()).bytes);
    const asked: ScanAsked = { reads: [], boxes: [] };
    const signal = new AbortController().signal;
    expect(await routedReader('text', readers(asked)).readBox(pages, 0, [50, 50, 300, 120], signal)).toEqual({ fields: {}, doubts: [plainDoubt('box-not-read')] });
    await routedReader('scan', readers(asked)).readBox(pages, 2, [50, 50, 300, 120], signal);
    expect(asked.boxes).toEqual([2]);
  });
});
