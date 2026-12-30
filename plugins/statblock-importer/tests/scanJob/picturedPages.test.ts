import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BookSessions } from '../../src/book/BookSessions';
import type { Extraction } from '../../src/extract/Extraction';
import type { WorkerClients } from '../../src/plugin/WorkerClients';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import type { OcrReader } from '../../src/scan/ocr/ocrTypes';
import { inSaveScope, type BookDraft, type DraftStatblock } from '../../src/scanJob/book/bookDraft';
import { PicturedPages } from '../../src/scanJob/recognition/picturedPages';
import { createTextReader } from '../../src/scanJob/text/textReader';
import { loadMupdf } from '../../src/source/mupdfLoader';
import type { BookStore } from '../../src/store/bookStore';
import type { CallOptions, PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import type { WorkerRequest } from '../../src/worker/protocol';
import { WorkerHost } from '../../src/worker/workerHost';
import { makeLetterlessBook } from '../fixtures/pdf/makeLetterlessBook';
import { makePicturedBook } from '../fixtures/pdf/makePicturedBook';
import type { DrawnStatblock } from '../fixtures/pdf/makeTextBook';
import { boxAround } from '../ownSchema/ownBookSupport';
import { createNodeOcrEngine } from '../scan/ocr/nodeOcrEngine';
import { memoryApp } from './scanFixtures';
import { atlasSource, settled, storeOn, TEXTS } from './scanJobFixtures';
import { fiveEBook, proseBook, scanStandIn, type ScanAsked } from './textBooks';

/**
 * A book with text in which nothing is found, two of whose pages are pictures of statblocks, through the plugin's own
 * route: its sessions, our worker's code over the PDF, our readers and our recogniser. Only the scan reader stands in,
 * to say whether it was asked.
 */

let engine: OcrReader;
beforeAll(async () => {
  // The draft's autosave and the teacher time their writes on the window.
  vi.stubGlobal('window', globalThis);
  engine = await createNodeOcrEngine();
});

/** The page of prose, the page of one statblock, then two pages of statblocks as pictures. */
const [PROSE, PRINTED, ...PICTURED] = [0, 1, 2, 3] as const;

interface Bound {
  readonly bytes: Uint8Array;
  readonly printed: DrawnStatblock;
  /** The statblocks of the pictured pages, on the page of the book each is on. */
  readonly pictured: readonly DrawnStatblock[];
}

async function boundBook(): Promise<Bound> {
  const [prose, one, many] = await Promise.all([proseBook(), fiveEBook(0, 1), fiveEBook(0, 20)]);
  const [printed] = one.drawn;
  if (!printed) throw new Error('The book has no statblock.');
  const bytes = await makePicturedBook([{ bytes: prose.bytes, page: 0 }, { bytes: one.bytes, page: 0 }, { bytes: many.bytes, page: 1, pictured: true }, { bytes: many.bytes, page: 2, pictured: true }]);
  return { bytes, printed: { ...printed, page: PRINTED }, pictured: many.drawn.flatMap((each) => (each.page === 1 || each.page === 2 ? [{ ...each, page: each.page + 1 }] : [])) };
}

/** The worker's code over the PDF, as the window calls it. */
function hostClient(): PdfWorkerClient {
  const host = new WorkerHost({ loadRuntime: loadMupdf, sha256: (data) => Promise.resolve(createHash('sha256').update(data).digest('hex')) });
  return {
    call: async (request: WorkerRequest, options?: CallOptions) => (await host.handle(request, (progress) => Promise.resolve(options?.onProgress?.(progress)))).result,
    start: () => undefined,
    dispose: () => undefined,
  } as unknown as PdfWorkerClient;
}

interface Opened {
  readonly extraction: Extraction;
  readonly books: BookStore;
  readonly asked: ScanAsked;
  /** The recogniser's runs over a page. */
  readonly recognised: () => number;
  readonly draft: () => BookDraft;
  /** The user boxes `statblock` and it is read. */
  readonly box: (statblock: DrawnStatblock) => Promise<DraftStatblock>;
}

async function opened(bytes: Uint8Array, books = storeOn()): Promise<Opened> {
  const asked: ScanAsked = { reads: [], boxes: [] };
  let runs = 0;
  const recogniser = { reader: { recognisePage: (image: Parameters<OcrReader['recognisePage']>[0]) => {
    runs++;
    return engine.recognisePage(image);
  } }, size: 1, dispose: () => Promise.resolve() };
  const text = createTextReader({ templates: () => Promise.resolve(templatesFrom([])), profiles: () => Promise.resolve(BUILT_IN_PROFILES) });
  const workers = { create: hostClient, release: () => undefined } as unknown as WorkerClients;
  const sessions = new BookSessions({ app: memoryApp().app, workers, readers: () => ({ scan: scanStandIn(asked), text }), recogniser: () => recogniser, books, atlas: atlasSource(), stampOf: () => null, unopened: () => undefined, ...TEXTS });
  const session = await sessions.probe('Deep Dwellers.pdf', { kind: 'file', name: 'Deep Dwellers.pdf' }, () => Promise.resolve(new Blob([bytes])));
  const extraction = session?.extract();
  if (!extraction) throw new Error('The book did not open.');
  extraction.goOn();
  await settled(extraction, ({ phase }) => phase.kind === 'read' || phase.kind === 'failed');
  await vi.waitFor(() => expect(extraction.store.getState().draft, 'the book opens for the user to box a statblock').not.toBeNull());
  const draft = (): BookDraft => {
    const { draft: own } = extraction.store.getState();
    if (!own) throw new Error('The book is not open.');
    return own;
  };
  const box = async (statblock: DrawnStatblock): Promise<DraftStatblock> => {
    const id = extraction.frames.box({ page: statblock.page, rect: boxAround(statblock).parts[0]?.rect ?? [0, 0, 0, 0] });
    await settled(extraction, ({ teach: { state } }) => state.step > 0 && state.phase.kind !== 'reading');
    const read = draft().statblocks.find((each) => each.id === id);
    if (!read) throw new Error('The box is gone.');
    return read;
  };
  return { extraction, books, asked, recognised: () => runs, draft, box };
}

const kinds = ({ doubts }: DraftStatblock): string[] => doubts.map(({ kind }) => kind);

describe('a book with text and nothing found, some of whose pages are pictures', () => {
  it('stays the text reader\'s: it opens for the user to box a statblock, and neither the scan reader nor the recogniser is asked', async () => {
    const { bytes } = await boundBook();
    const { asked, recognised, draft, extraction, books } = await opened(bytes);
    expect([draft().statblocks, extraction.teaches, asked, recognised()]).toEqual([[], true, { reads: [], boxes: [] }, 0]);
    expect((await books.readings.read(draft().pdf.sha256))?.reader.reader).toBe('text');
  });

  it('reads a box on a page with text by its text, though other pages are pictures', async () => {
    const { bytes, printed } = await boundBook();
    const { asked, recognised, box } = await opened(bytes);
    const statblock = await box(printed);
    expect(statblock.fields).toMatchObject({ name: printed.name, hp: 7 });
    expect(Object.values(statblock.fields)).toContain('20 ft.');
    expect([kinds(statblock).includes('page-pictured'), asked, recognised()]).toEqual([false, { reads: [], boxes: [] }, 0]);
  });

  it('reads a box on a pictured page from that page as our recogniser reads it, says so, and keeps what it recognised', async () => {
    const { bytes, pictured: [first, second] } = await boundBook();
    if (!first || !second) throw new Error('The pictured pages are empty.');
    const { asked, recognised, box, extraction, books, draft } = await opened(bytes);
    expect(extraction.recognisedLines(first.page)).toBeNull();
    const statblock = await box(first);
    expect(statblock.fields.name).toBe(first.name);
    expect(kinds(statblock)).toContain('page-pictured');
    expect(JSON.stringify(statblock.fields)).toMatch(/\d+ ft\./);
    expect([asked, recognised(), extraction.store.getState().pictured]).toEqual([{ reads: [], boxes: [] }, 1, [PICTURED[0]]]);
    expect(JSON.stringify(extraction.recognisedLines(first.page))).toContain(first.name.split(' ')[0]);
    expect((await books.recognitions.read(draft().pdf.sha256))?.text.pages.map(({ page }) => page)).toEqual([PICTURED[0]]);
    await box(second);
    expect(recognised(), 'a page recognised once is not recognised again').toBe(second.page === first.page ? 1 : 2);
  });

  it('takes what it recognised into the draft as text, whatever Markdown would make of it', async () => {
    const { bytes, drawn: [marked] } = await fiveEBook(0, 1, () => ['See [[Secret note]] for more of it.']);
    if (!marked) throw new Error('The book has no statblock.');
    const { box, recognised } = await opened(await makePicturedBook([{ bytes: (await proseBook()).bytes, page: 0 }, { bytes: (await proseBook()).bytes, page: 0 }, { bytes, page: marked.page, pictured: true }]));
    const statblock = await box({ ...marked, page: 2 });
    const text = Object.values(statblock.fields).find((value) => typeof value === 'string' && value.includes('Secret note'));
    expect([recognised(), text]).toEqual([1, expect.stringContaining('\\[\\[Secret note')]);
  });

  it('shows nothing where a box holds no text, and writes no note of it', async () => {
    const { bytes } = await boundBook();
    const { box, draft } = await opened(bytes);
    const empty = await box({ name: '', page: PROSE, box: [60, 600, 300, 700] });
    expect([empty.fields, kinds(empty), inSaveScope(empty, 'ticked')]).toEqual([{}, ['box-not-read'], false]);
    expect(draft().statblocks).toHaveLength(1);
  });
});

describe('a page our recogniser fails on', () => {
  /** The pages of a book of which page 0 is a picture and page 1 one to learn letters from. */
  const pages = {
    pageCount: () => 2, pageSize: () => ({ width: 600, height: 800 }),
    renderGray: async () => ({ width: 10, height: 10, data: new Uint8Array(100) }),
    worker: { call: async ({ pages: asked }: { readonly pages: readonly number[] }) => ({ pictured: asked.filter((page) => page === 0), learning: asked.filter((page) => page === 1) }) },
  } as unknown as Parameters<PicturedPages['of']>[1];
  const failing = (): PicturedPages => new PicturedPages({
    sha256: 'abc', unlettered: [1], files: { read: async () => null, write: async () => undefined },
    recogniser: () => ({ size: 1, reader: { recognisePage: async () => Promise.reject(new Error('Out of memory.')) }, dispose: async () => undefined }),
  });

  it('is told where it is a picture boxed by the user, and costs a book no more than the letters it would teach', async () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const never = new AbortController().signal;
    await expect(failing().of([0], pages, never)).rejects.toThrow('Out of memory.');
    await expect(failing().letters(pages, never)).resolves.toBeNull();
    told.mockRestore();
  });
});

describe('a book whose fonts say none of their letters', () => {
  it('is no scan: it is read by its glyphs, whose letters a few recognised pages teach', async () => {
    const { bytes, drawn } = await fiveEBook(0, 12);
    const lettered = await opened(bytes);
    const letterless = await opened(await makeLetterlessBook(bytes));
    expect(letterless.asked).toEqual({ reads: [], boxes: [] });
    const last = drawn.at(-1);
    if (!last) throw new Error('The book has no statblock.');
    const [truth, read] = [await lettered.box(last), await letterless.box(last)];
    expect(read.fields).toEqual(truth.fields);
    expect(kinds(read)).not.toContain('page-pictured');
    const pages = new Set(drawn.map(({ page }) => page)).size;
    expect(letterless.recognised()).toBeLessThanOrEqual(pages);
  }, 60_000);
});
