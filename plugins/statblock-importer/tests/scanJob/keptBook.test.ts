import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { WorkerClients } from '../../src/plugin/WorkerClients';
import { draftPdfOf } from '../../src/book/pdfRecord';
import { libraryBooks, liveOf } from '../../src/library/libraryModel';
import { keptReadingFile, readShare, type KeptReading } from '../../src/scanJob/reading/keptReading';
import type { BookStore } from '../../src/store/bookStore';
import { BookSessions } from '../../src/book/BookSessions';
import type { ExtractionState } from '../../src/extract/extractionState';
import type { PdfDocInfo } from '../../src/source/pdfTypes';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import { info, SHA } from '../support/jobFixtures';
import { fiveE, memoryAdapter, memoryApp } from './scanFixtures';
import { fakeClient, fakeReader, fakeTextReader, atlasSource, makeExtraction, makeJob, memoryLastSystem, READINGS, scanInfo, settled, storeOn, TEXTS, type ReaderLog } from './scanJobFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const BOOK = [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin'), fiveE(5, 'Ogre')];
const PDF = draftPdfOf(scanInfo(8), 'Deep Dwellers.pdf', { kind: 'vault', path: 'Books/Deep Dwellers.pdf' });
const READER = { reader: 'scan', version: 1 } as const;
const COMPLETE: KeptReading = { version: 1, pdf: PDF, reader: READER, template: 'builtin:5e-2024-monster', statblocks: BOOK, skippedPages: [6], progress: { kind: 'complete' } };

/** The writes of kept readings, by the file they went to. */
function readingWrites(disk: ReturnType<typeof memoryAdapter>): string[] {
  const writes: string[] = [];
  const write = disk.write.bind(disk);
  disk.write = (path, data) => {
    if (path.startsWith(READINGS)) writes.push(data);
    return write(path, data);
  };
  return writes;
}

function jobsFor(opened: PdfDocInfo, books: BookStore, log: ReaderLog): BookSessions {
  const workers = { create: (): PdfWorkerClient => fakeClient(opened).client, release: () => undefined } as unknown as WorkerClients;
  const reader = fakeReader(BOOK, undefined, undefined, log);
  return new BookSessions({ app: memoryApp().app, workers, readers: () => ({ scan: reader, text: fakeTextReader([]) }), books, atlas: atlasSource(), stampOf: () => null, unopened: () => undefined, ...TEXTS, lastSystem: memoryLastSystem() });
}

const file = (): Promise<ArrayBuffer> => Promise.resolve(new ArrayBuffer(4));

describe('a book read once', () => {
  it('keeps a finished reading, written once', async () => {
    const { extraction, readings, disk } = makeExtraction(BOOK, 8);
    const writes = readingWrites(disk);
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.step === 'book');
    expect(writes).toHaveLength(1);
    expect(await readings.read(SHA)).toEqual({ ...COMPLETE, skippedPages: [] });
  });

  it('opens the book from a kept reading, with the template it was read for, and never reads the pages', async () => {
    const { extraction, log } = makeExtraction(BOOK, 8, { kept: COMPLETE });
    expect(extraction.store.getState()).toMatchObject({ phase: { kind: 'read' }, statblocks: BOOK, skippedPages: [6] });
    const opened = await settled(extraction, (state) => state.step === 'book');
    expect([opened.templateId, opened.draft?.templateId]).toEqual(['builtin:5e-2024-monster', 'builtin:5e-2024-monster']);
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    expect(log.reads).toBe(0);
    expect(opened.draft?.statblocks.map((statblock) => statblock.id)).toEqual(BOOK.map((statblock) => statblock.id));
  });

  it('opens a book with a kept reading on it, from a drop or the library, whatever its pages hold', async () => {
    const books = storeOn();
    await books.readings.write(COMPLETE);
    const log: ReaderLog = { reads: 0, pages: [] };
    const text = { ...info(8), pages: scanInfo(8).pages };
    const job = await jobsFor(text, books, log).probe('Deep Dwellers.pdf', { kind: 'file', name: 'Deep Dwellers.pdf' }, file);
    expect(job?.extraction?.store.getState()).toMatchObject({ phase: { kind: 'read' }, statblocks: BOOK });
    job?.extraction?.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    expect(log.reads).toBe(0);
    const unread = await jobsFor(text, storeOn(), log).probe('Deep Dwellers.pdf', { kind: 'file', name: 'Deep Dwellers.pdf' }, file);
    expect([unread?.extraction, unread?.getStatus().stage]).toEqual([null, { kind: 'unread' }]);
  });
});

/** A book with text whose kept reading (by default one that found nothing) is stamped `stamp` in its file, as the job for it opens and then reads. */
async function reopened(stamp: unknown, kept: KeptReading = { ...COMPLETE, statblocks: [], skippedPages: [] }): Promise<{ state: ExtractionState; read: () => Promise<KeptReading | null>; logs: Record<'scan' | 'text', ReaderLog>; resumesAt: number | null }> {
  const disk = memoryAdapter();
  const books = storeOn(disk);
  const { readings } = books;
  await disk.write(readings.path(SHA), JSON.stringify({ ...(keptReadingFile(kept) as object), reader: stamp }));
  const logs = { scan: { reads: 0, pages: [] }, text: { reads: 0, pages: [] } };
  const readers = { scan: fakeReader([], undefined, undefined, logs.scan), text: fakeTextReader(BOOK, logs.text) };
  const workers = { create: (): PdfWorkerClient => fakeClient({ ...info(8), pages: scanInfo(8).pages }).client, release: () => undefined } as unknown as WorkerClients;
  const jobs = new BookSessions({ app: memoryApp().app, workers, readers: () => readers, books, atlas: atlasSource(), stampOf: () => null, unopened: () => undefined, ...TEXTS, lastSystem: memoryLastSystem() });
  const job = await jobs.probe('Deep Dwellers.pdf', { kind: 'vault', path: 'Books/Deep Dwellers.pdf' }, file);
  const extraction = job?.extraction;
  if (!extraction) throw new Error('No extraction.');
  const state = extraction.store.getState();
  const read = async (): Promise<KeptReading | null> => {
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (current) => current.phase.kind === 'read');
    return readings.read(SHA);
  };
  return { state, read, logs, resumesAt: extraction.resumesAt };
}

describe('a reading that found nothing', () => {

  it('is read again by itself where another reader made it, and kept as the new reader read it', async () => {
    const { state, read, logs } = await reopened({ reader: 'scan', version: 1 });
    expect([state.phase.kind, state.statblocks]).toEqual(['idle', []]);
    expect((await read())?.reader).toEqual({ reader: 'text', version: 1 });
    expect([logs.text.reads, logs.scan.reads]).toEqual([1, 0]);
  });

  it('stays as it is where the book\'s own reader made it, or the scan reader the text reader of the same version handed it to, as stamped now or before', async () => {
    for (const stamp of [{ reader: 'text', version: 1 }, { reader: 'scan', version: 1, textVersion: 1 }, { reader: 'text', version: 1001 }]) {
      const { state, logs } = await reopened(stamp);
      expect([state.step, state.phase.kind, logs.text.reads, logs.scan.reads], JSON.stringify(stamp)).toEqual(['reading', 'read', 0, 0]);
    }
  });

  it('is read again where a text reader of another version handed the book on', async () => {
    const { state, read, logs } = await reopened({ reader: 'scan', version: 1, textVersion: 0 });
    expect(state.phase.kind).toBe('idle');
    expect((await read())?.reader).toEqual({ reader: 'text', version: 1 });
    expect([logs.text.reads, logs.scan.reads]).toEqual([1, 0]);
  });
});

describe('a reading stopped partway', () => {
  it('keeps what it read when stopped, and goes on from the first page it had not finished', async () => {
    let release = (): void => undefined;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = makeExtraction(BOOK, 8, { gate: { page: 4, wait }, keepEveryMs: 0 });
    first.extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await vi.waitFor(() => expect(first.log.pages).toEqual([0, 1, 2, 3]));
    first.extraction.stop();
    release();
    await vi.waitFor(async () => expect((await first.readings.read(SHA))?.progress).toMatchObject({ kind: 'partial', checkpoint: { nextPage: 4 } }));
    const kept = await first.readings.read(SHA);
    expect(kept?.statblocks).toEqual(BOOK.slice(0, 2));

    const again = makeExtraction(BOOK, 8, { kept });
    expect(again.extraction.store.getState()).toMatchObject({ step: 'reading', phase: { kind: 'stopped', page: 5, total: 8 }, statblocks: BOOK.slice(0, 2) });
    expect(again.extraction.resumesAt).toBe(5);
    again.extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    const fitted = await settled(again.extraction, (state) => state.step === 'book');
    expect(again.log.pages).toEqual([4, 5, 6, 7]);
    expect(fitted.statblocks).toEqual(BOOK);
    expect((await again.readings.read(SHA))?.progress).toEqual({ kind: 'complete' });
  });

  it('kept by the text reader of before on a book with text, goes on with the scan reader from where it stopped, and ends stamped as that scan reader\'s', async () => {
    const stopped: KeptReading = { ...COMPLETE, statblocks: BOOK.slice(0, 2), skippedPages: [], progress: { kind: 'partial', checkpoint: { nextPage: 4, boxes: [], vocabulary: [], widths: [] } } };
    const { read, logs, resumesAt } = await reopened({ reader: 'text', version: 1001 }, stopped);
    expect(resumesAt).toBe(5);
    expect((await read())?.reader).toEqual({ reader: 'scan', version: 1, textVersion: 1 });
    expect([logs.text.reads, logs.scan.pages]).toEqual([0, [4, 5, 6, 7]]);
  });

  it('names one page when stopped, the one it reads on from, on its card and in the library alike', async () => {
    let release = (): void => undefined;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { job, readings, books } = makeJob(BOOK, 8, { gate: { page: 4, wait }, keepEveryMs: 0 });
    const extraction = job.extract();
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await vi.waitFor(() => expect(extraction.store.getState().phase).toMatchObject({ kind: 'reading', page: 4 }));
    extraction.stop();
    release();
    await vi.waitFor(async () => expect((await readings.read(SHA))?.progress.kind).toBe('partial'));
    const { phase } = extraction.store.getState();
    expect(phase).toEqual({ kind: 'stopped', page: extraction.resumesAt, total: 8 });
    const live = libraryBooks({ entries: new Map(), live: [liveOf(job)], places: new Map(), covers: new Set() });
    const kept = await readings.read(SHA);
    if (!kept) throw new Error('Nothing was kept.');
    expect([live[0]?.stage, books.entry(SHA)?.progress]).toEqual([{ kind: 'stopped', share: readShare(kept), found: 2 }, { kind: 'stopped', share: readShare(kept), found: 2 }]);
  });

  it('shows what it read before and the page it goes on from as soon as it reads on', () => {
    const kept: KeptReading = { ...COMPLETE, statblocks: BOOK.slice(0, 2), skippedPages: [2], progress: { kind: 'partial', checkpoint: { nextPage: 4, boxes: [], vocabulary: [], widths: [] } } };
    const { extraction } = makeExtraction(BOOK, 8, { kept });
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    expect(extraction.store.getState()).toMatchObject({ step: 'reading', phase: { kind: 'reading', page: 5, total: 8 }, statblocks: BOOK.slice(0, 2), skippedPages: [2] });
  });

  it('keeps nothing more once its book is forgotten, though the reading stops after', async () => {
    let release = (): void => undefined;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const disk = memoryAdapter();
    const writes = readingWrites(disk);
    const log: ReaderLog = { reads: 0, pages: [] };
    const workers = { create: (): PdfWorkerClient => fakeClient(scanInfo(8)).client, release: () => undefined } as unknown as WorkerClients;
    const reader = fakeReader(BOOK, { page: 4, wait }, undefined, log);
    const jobs = new BookSessions({ app: memoryApp().app, workers, readers: () => ({ scan: reader, text: fakeTextReader([]) }), books: storeOn(disk), atlas: atlasSource(), stampOf: () => null, unopened: () => undefined, ...TEXTS, lastSystem: memoryLastSystem() });
    const job = await jobs.probe('Deep Dwellers.pdf', { kind: 'vault', path: 'Books/Deep Dwellers.pdf' }, file);
    job?.extract().start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await vi.waitFor(() => expect(log.pages).toEqual([0, 1, 2, 3]));
    await jobs.discard(job?.sessionId ?? '');
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(writes).toEqual([]);
  });

  it('keeps what it read now and then while it reads, not after every page', async () => {
    const { extraction, disk } = makeExtraction(BOOK, 8, { keepEveryMs: 60_000 });
    const writes = readingWrites(disk);
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.step === 'book');
    expect(writes.map((data) => (JSON.parse(data) as KeptReading).progress.kind)).toEqual(['complete']);
  });

  it('reads again from the start a partial reading another reader version made, and only when asked', async () => {
    const partial: KeptReading = { ...COMPLETE, reader: { ...READER, version: 0 }, statblocks: BOOK.slice(0, 1), progress: { kind: 'partial', checkpoint: { nextPage: 2, boxes: [], vocabulary: [], widths: [] } } };
    const { extraction, log } = makeExtraction(BOOK, 8, { kept: partial });
    expect(extraction.store.getState().phase).toEqual({ kind: 'stopped', page: 3, total: 8 });
    expect(extraction.resumesAt).toBeNull();
    expect(log.reads).toBe(0);
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.step === 'book');
    expect(log.pages).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('reading a book again on purpose', () => {
  it('runs the reader once from the first page, past the kept reading, and keeps the new one', async () => {
    const books = storeOn();
    const { readings } = books;
    await readings.write({ ...COMPLETE, statblocks: BOOK.slice(0, 1), progress: { kind: 'partial', checkpoint: { nextPage: 2, boxes: [], vocabulary: [], widths: [] } } });
    const log: ReaderLog = { reads: 0, pages: [] };
    const jobs = jobsFor(scanInfo(8), books, log);
    const job = await jobs.probe('Deep Dwellers.pdf', { kind: 'vault', path: 'Books/Deep Dwellers.pdf' }, file);
    if (!job) throw new Error('No job.');
    jobs.readAgain(job.sessionId);
    const fitted = await settled(job.extract(), (state) => state.step === 'book' && state.phase.kind === 'read');
    expect(log.reads).toBe(1);
    expect(log.pages).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(fitted.statblocks).toEqual(BOOK);
    expect((await readings.read(SHA))?.statblocks).toEqual(BOOK);
  });

  it('is not done for a book with a draft: its edits, art and save records stay as they are', async () => {
    const books = storeOn();
    const { readings, drafts } = books;
    await readings.write(COMPLETE);
    const made = makeExtraction(BOOK, 8, { kept: COMPLETE });
    await settled(made.extraction, (state) => state.step === 'book');
    made.extraction.book.edit({ type: 'setField', id: 'statblock-1', key: 'ac', value: 18 });
    const draft = made.extraction.store.getState().draft;
    if (!draft) throw new Error('The book did not open.');
    await drafts.write(draft);
    const log: ReaderLog = { reads: 0, pages: [] };
    const jobs = jobsFor(scanInfo(8), books, log);
    const job = await jobs.probe('Deep Dwellers.pdf', { kind: 'vault', path: 'Books/Deep Dwellers.pdf' }, file);
    if (!job) throw new Error('No job.');
    jobs.readAgain(job.sessionId);
    expect(log.reads).toBe(0);
    expect(job.extraction?.store.getState()).toMatchObject({ step: 'book', draft });
    expect(await drafts.read(SHA)).toEqual(draft);
  });
});
