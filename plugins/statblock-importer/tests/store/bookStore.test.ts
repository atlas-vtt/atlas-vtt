import { beforeAll, describe, expect, it, vi } from 'vitest';
import { keepKnown, knownInfo } from '../../src/library/knownPdfs';
import { newReaderRecord } from '../../src/read/readerRecord';
import type { DraftPdf } from '../../src/book/pdfRecord';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftFile } from '../../src/scanJob/book/draftParse';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import type { KeptReading } from '../../src/scanJob/reading/keptReading';
import { Autosave } from '../../src/store/autosave';
import { BookStore, WORKED_WRITE_EVERY_MS } from '../../src/store/bookStore';
import { SEARCH_INDEX_VERSION } from '../../src/store/searchIndexFiles';
import { OCR_TEXT_VERSION, packOcrText, type OcrText } from '../../src/textReader/ocr/ocrText';
import { info } from '../support/jobFixtures';
import { bookPdf, fiveE, memoryAdapter } from '../scanJob/scanFixtures';
import { OLD_A, OLD_B, OLD_C, OLD_COLLECTIONS, OLD_DRAFT_A, OLD_READER_A, OLD_READER_C, OLD_READING_B, OLD_READING_C } from './oldInstallFiles';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const DIR = '.obsidian/plugins/atlas-books';
const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const C = 'c'.repeat(64);

function draftFor(pdf: DraftPdf): BookDraft {
  return draftOf(pdf, [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')], { templateId: null, createMode: 'new', folder: 'Bestiary' });
}

function readingFor(pdf: DraftPdf, progress: KeptReading['progress'] = { kind: 'complete' }): KeptReading {
  return { version: 1, pdf, reader: { reader: 'scan', version: 1 }, template: 'builtin:5e-2024-monster', statblocks: [fiveE(1, 'Aboleth')], skippedPages: [], progress };
}

const files = (disk: ReturnType<typeof memoryAdapter>, folder: string): string[] => [...disk.files.keys(), ...disk.binary.keys()].filter((path) => path.startsWith(`${DIR}/${folder}/`)).sort();

describe('a book\'s file', () => {
  it('reads back as it was written, named by the PDF\'s hash, and is gone once removed', async () => {
    const disk = memoryAdapter();
    const store = new BookStore(disk, DIR);
    const draft = draftFor(bookPdf(A, 'Deep Dwellers.pdf', 8));
    await store.drafts.write(draft);
    expect(files(disk, 'drafts')).toEqual([`${DIR}/drafts/${A}.json`]);
    expect(await store.drafts.read(A)).toEqual(draft);
    expect(await store.drafts.read(B)).toBeNull();
    await store.drafts.remove(A);
    expect([files(disk, 'drafts'), await store.drafts.read(A)]).toEqual([[], null]);
  });

  it('keeps the file written last whole when a write is cut off before the move, and reads the one a crash left half moved', async () => {
    const disk = memoryAdapter();
    const store = new BookStore(disk, DIR);
    const draft = draftFor(bookPdf(A, 'Deep Dwellers.pdf', 8));
    await store.drafts.write(draft);
    // Every try of the write is cut off before the move.
    const rename = disk.rename.bind(disk);
    disk.rename = () => Promise.reject(new Error('The disk is full.'));
    await expect(store.drafts.write(draftReducer(draft, { type: 'toggle', id: 'statblock-1' }))).rejects.toThrow('The disk is full.');
    disk.rename = rename;
    // The old draft was removed and the new one is complete beside it: that one is read.
    expect((await store.drafts.read(A))?.statblocks[0]?.included).toBe(true);
    disk.files.set(`${DIR}/drafts/${A}.json.tmp`, '{"version":1,"pdf":');
    disk.files.set(`${DIR}/drafts/${A}.json`, JSON.stringify(draftFile(draft)));
    expect((await store.drafts.read(A))?.statblocks[0]?.included).toBe(false);
  });

  it('is written, changed and removed in the order asked for, across every folder of the book', async () => {
    const store = new BookStore(memoryAdapter(), DIR);
    const draft = draftFor(bookPdf(A, 'Deep Dwellers.pdf', 8));
    const edited = draftReducer(draft, { type: 'setField', id: 'statblock-1', key: 'ac', value: 30 });
    const [, updated] = await Promise.all([store.drafts.write(edited), store.drafts.update(A, (current) => draftReducer(current, { type: 'setFolder', folder: 'Monsters' })), store.drafts.write(draftReducer(edited, { type: 'chooseScope', scope: 'tokens' }))]);
    expect([updated?.statblocks[0]?.fields.ac, updated?.folder, (await store.drafts.read(A))?.saveScope]).toEqual([30, 'Monsters', 'tokens']);
    await Promise.all([store.readings.write(readingFor(draft.pdf)), store.drafts.write(draft), store.forget(A)]);
    expect([await store.drafts.read(A), await store.readings.read(A), store.entry(A)]).toEqual([null, null, null]);
    await expect(store.drafts.update(B, (current) => current)).resolves.toBeNull();
  });

  it('is written by its autosave a moment after the last change, the last change winning, and never after it is removed', async () => {
    vi.useFakeTimers();
    try {
      const disk = memoryAdapter();
      const store = new BookStore(disk, DIR);
      const autosave = new Autosave<BookDraft>(store.drafts, 'draft', 500);
      let current = draftFor(bookPdf(A, 'Deep Dwellers.pdf', 8));
      for (const value of [19, 20, 21]) {
        current = draftReducer(current, { type: 'setField', id: 'statblock-1', key: 'ac', value });
        autosave.schedule(current);
        await vi.advanceTimersByTimeAsync(200);
      }
      expect(files(disk, 'drafts')).toEqual([]);
      await vi.advanceTimersByTimeAsync(500);
      expect((await store.drafts.read(A))?.statblocks[0]?.fields.ac).toBe(21);
      autosave.schedule(draftReducer(current, { type: 'setField', id: 'statblock-1', key: 'ac', value: 22 }));
      await autosave.remove(A);
      await vi.advanceTimersByTimeAsync(1000);
      expect(files(disk, 'drafts')).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a book\'s entry', () => {
  it('follows what is written of the book: opened, read partway, read, then drafted', async () => {
    const store = new BookStore(memoryAdapter(), DIR);
    const pdf = bookPdf(A, 'Deep Dwellers.pdf', 8, { vaultPath: 'Books/Deep Dwellers.pdf' });
    await store.readers.write(newReaderRecord(pdf));
    expect(store.entry(A)).toMatchObject({ pdf, collectionId: null, progress: { kind: 'unread' } });
    await store.readings.write(readingFor(pdf, { kind: 'partial', checkpoint: { nextPage: 4, boxes: [], vocabulary: [], widths: [] } }));
    expect(store.entry(A)?.progress).toEqual({ kind: 'stopped', share: 0.5, found: 1 });
    await store.readings.write(readingFor(pdf));
    expect(store.entry(A)?.progress).toEqual({ kind: 'read', found: 1 });
    await store.drafts.write(draftFor(pdf));
    await store.readings.write(readingFor(pdf));
    expect(store.entry(A)?.progress).toEqual({ kind: 'draft', statblocks: 2, withArt: 0, save: 'unsaved' });
  });

  it('is kept in one file the next start lists from, without reading a book\'s files', async () => {
    const disk = memoryAdapter();
    const first = new BookStore(disk, DIR);
    await first.drafts.write(draftFor(bookPdf(A, 'Deep Dwellers.pdf', 8, { vaultPath: 'Books/Deep Dwellers.pdf' })));
    await first.place(A, 'Bestiaries');
    disk.files.set(`${DIR}/drafts/${A}.json`, 'no longer a draft');
    const next = new BookStore(disk, DIR);
    await next.load();
    expect(next.entry(A)).toMatchObject({ pdf: { fileName: 'Deep Dwellers.pdf', vaultPath: 'Books/Deep Dwellers.pdf' }, collectionId: 'Bestiaries', progress: { kind: 'draft', statblocks: 2 } });
  });

  it('keeps the game system chosen for the book across a start, another system as well as a template', async () => {
    const disk = memoryAdapter();
    const first = new BookStore(disk, DIR);
    const pdf = bookPdf(A, 'Deep Dwellers.pdf', 8, { vaultPath: 'Books/Deep Dwellers.pdf' });
    const other = bookPdf(B, 'Marsh Guide.pdf', 4, { vaultPath: 'Books/Marsh Guide.pdf' });
    await first.readers.write(newReaderRecord(pdf));
    await first.readers.write(newReaderRecord(other));
    await first.choose(pdf, { kind: 'system', systemId: 'builtin:lantern' });
    await first.choose(pdf, { kind: 'template', templateId: 'builtin:cairn-creature' });
    await first.choose(other, { kind: 'another' });
    const next = new BookStore(disk, DIR);
    await next.load();
    expect([next.entry(A)?.system, next.entry(B)?.system]).toEqual([{ kind: 'template', templateId: 'builtin:cairn-creature' }, { kind: 'another' }]);
    await next.choose(other, { kind: 'system', systemId: 'builtin:lantern' });
    const third = new BookStore(disk, DIR);
    await third.load();
    expect(third.entry(B)?.system).toEqual({ kind: 'system', systemId: 'builtin:lantern' });
    expect(next.entry(B)).toMatchObject({ pdf: { fileName: 'Marsh Guide.pdf' }, progress: { kind: 'unread' } });
  });

  it('reads an entry kept before the choice, or with a choice that is none, as a book with nothing chosen', async () => {
    const disk = memoryAdapter();
    const first = new BookStore(disk, DIR);
    const pdf = bookPdf(A, 'Deep Dwellers.pdf', 8, { vaultPath: 'Books/Deep Dwellers.pdf' });
    await first.readers.write(newReaderRecord(pdf));
    const kept = JSON.parse(disk.files.get(`${DIR}/books.json`) ?? '{}') as { books: Record<string, unknown>[] };
    expect(kept.books[0]).not.toHaveProperty('system');
    for (const system of [7, 'builtin:cairn-creature', null, { kind: 'system' }, { kind: 'template', templateId: '' }, { kind: 'mystery' }]) {
      disk.files.set(`${DIR}/books.json`, JSON.stringify({ ...kept, books: [{ ...kept.books[0], system }] }));
      const next = new BookStore(disk, DIR);
      await next.load();
      expect(next.entry(A)).toMatchObject({ pdf: { fileName: 'Deep Dwellers.pdf' }, progress: { kind: 'unread' } });
      expect(next.entry(A)).not.toHaveProperty('system');
    }
  });

  it('is made from the book\'s files where a crash wrote them and not the entry, and goes where its files are all gone', async () => {
    const disk = memoryAdapter();
    const first = new BookStore(disk, DIR);
    await first.readers.write(newReaderRecord(bookPdf(A, 'Deep Dwellers.pdf', 8)));
    await first.readers.write(newReaderRecord(bookPdf(B, 'Sky Lords.pdf', 8)));
    const catalogue = disk.files.get(`${DIR}/books.json`) ?? '';
    await first.readers.write(newReaderRecord(bookPdf(C, 'Sea Kings.pdf', 8)));
    disk.files.set(`${DIR}/books.json`, catalogue);
    disk.files.delete(`${DIR}/reader/${B}.json`);
    const next = new BookStore(disk, DIR);
    await next.load();
    expect([...next.getSnapshot().keys()].sort()).toEqual([A, C]);
    expect(JSON.parse(disk.files.get(`${DIR}/books.json`) ?? '{}').books.map((entry: { pdf: { sha256: string } }) => entry.pdf.sha256).sort()).toEqual([A, C]);
  });

  it('is never written while the entries cannot be read, and is read on the next try', async () => {
    const disk = memoryAdapter();
    const first = new BookStore(disk, DIR);
    await first.drafts.write(draftFor(bookPdf(A, 'Deep Dwellers.pdf', 8)));
    await first.readers.write(newReaderRecord(bookPdf(B, 'Sky Lords.pdf', 8)));
    await first.place(A, 'Bestiaries');
    const catalogue = disk.files.get(`${DIR}/books.json`);
    const list = disk.list;
    disk.list = () => Promise.reject(new Error('The folder could not be listed.'));
    const next = new BookStore(disk, DIR);
    await next.load();
    await next.readers.write(newReaderRecord(bookPdf(C, 'Sea Kings.pdf', 8)));
    await next.worked(B);
    expect(disk.files.get(`${DIR}/books.json`)).toBe(catalogue);
    disk.list = list;
    await next.load();
    expect([...next.getSnapshot().keys()].sort()).toEqual([A, B, C]);
    expect(next.entry(A)?.collectionId).toBe('Bestiaries');
  });

  it('is written with when its book was worked on at most every few seconds, the last time once the wait is over or the library closes', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      const disk = memoryAdapter();
      const store = new BookStore(disk, DIR);
      await store.readers.write(newReaderRecord(bookPdf(A, 'Deep Dwellers.pdf', 8)));
      const write = disk.write;
      const written: number[] = [];
      disk.write = async (path, data): Promise<void> => {
        if (path.startsWith(`${DIR}/books.json`)) written.push(JSON.parse(data).books[0].workedAt);
        await write(path, data);
      };
      for (const at of [10_000, 11_000, 12_000, 13_000]) {
        vi.setSystemTime(at);
        await store.worked(A);
      }
      expect([store.entry(A)?.workedAt, written]).toEqual([13_000, [10_000]]);
      await vi.advanceTimersByTimeAsync(WORKED_WRITE_EVERY_MS);
      expect(written).toEqual([10_000, 13_000]);
      vi.setSystemTime(30_000);
      await store.worked(A);
      vi.setSystemTime(31_000);
      await store.worked(A);
      await store.close(Promise.resolve());
      expect(written).toEqual([10_000, 13_000, 30_000, 31_000]);
      await vi.advanceTimersByTimeAsync(WORKED_WRITE_EVERY_MS);
      expect(written).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes a PDF opened again from elsewhere as its place, and keeps its place for one opened from outside the vault', async () => {
    const store = new BookStore(memoryAdapter(), DIR);
    const pdf = bookPdf(A, 'Deep Dwellers.pdf', 8, { vaultPath: 'Books/Deep Dwellers.pdf' });
    await store.readers.write(newReaderRecord(pdf));
    await store.seen({ ...pdf, vaultPath: null });
    expect(store.entry(A)?.pdf.vaultPath).toBe('Books/Deep Dwellers.pdf');
    await store.seen({ ...pdf, fileName: 'Dwellers.pdf', vaultPath: 'Shelf/Dwellers.pdf' });
    expect(store.entry(A)?.pdf).toMatchObject({ fileName: 'Dwellers.pdf', vaultPath: 'Shelf/Dwellers.pdf' });
  });

  it('keeps dirty and retries on flush when writing books.json fails', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const disk = memoryAdapter();
      const store = new BookStore(disk, DIR);
      await store.readers.write(newReaderRecord(bookPdf(A, 'Deep Dwellers.pdf', 8)));
      const realWrite = disk.write.bind(disk);
      disk.write = (path, data) => (path.startsWith(`${DIR}/books.json`) ? Promise.reject(new Error('disk busy')) : realWrite(path, data));

      await store.place(A, 'Bestiaries');
      expect(store.hasPending).toBe(true);

      disk.write = realWrite;
      await store.flush();
      expect(store.hasPending).toBe(false);
      const reloaded = new BookStore(disk, DIR);
      await reloaded.load();
      expect(reloaded.entry(A)?.collectionId).toBe('Bestiaries');
    } finally {
      errorSpy.mockRestore();
    }
  });
});

const RECOGNITION: OcrText = {
  version: OCR_TEXT_VERSION,
  pages: [{ page: 2, lines: [{ box: [10, 20, 90, 32], baseline: 30, words: [{ text: 'Goblin', confidence: 91.5, box: [10, 20, 60, 32], inked: true, stroke: 1.2, slant: 0 }] }] }],
};

describe('a scanned book\'s recognition', () => {
  it('reads back as it was written, with the file\'s text to hand to the worker', async () => {
    const store = new BookStore(memoryAdapter(), DIR);
    const json = packOcrText(RECOGNITION);
    await store.recognitions.write(A, json);
    expect(await store.recognitions.read(A)).toEqual({ text: RECOGNITION, json: `${json}` });
    expect(await store.recognitions.read(B)).toBeNull();
  });

  it('is refused whole when it is of another version or a word is not what it should be, and the book\'s other files stay', async () => {
    const disk = memoryAdapter();
    const store = new BookStore(disk, DIR);
    const draft = draftFor(bookPdf(A, 'Deep Dwellers.pdf', 8));
    await store.drafts.write(draft);
    const page = RECOGNITION.pages[0];
    const bad = [
      { ...RECOGNITION, version: OCR_TEXT_VERSION - 1 },
      { ...RECOGNITION, pages: [{ ...page, lines: [{ ...page?.lines[0], words: [{ text: 'Goblin', confidence: '91', box: [10, 20, 60, 32], inked: true, stroke: 1.2, slant: 0 }] }] }] },
      { ...RECOGNITION, pages: [page, page] },
    ];
    for (const value of bad) {
      disk.files.set(`${DIR}/recognition/${A}.json`, JSON.stringify(value));
      expect(await store.recognitions.read(A)).toBeNull();
    }
    disk.files.set(`${DIR}/recognition/${A}.json`, '{"version":3,"pages":[');
    expect(await store.recognitions.read(A)).toBeNull();
    expect(await store.drafts.read(A)).toEqual(draft);
  });
});

describe('a book forgotten', () => {
  it('loses every file the importer kept of it and its entry, and no other book\'s', async () => {
    const disk = memoryAdapter();
    const store = new BookStore(disk, DIR);
    for (const sha256 of [A, B]) {
      const pdf = bookPdf(sha256, `${sha256.slice(0, 1)}.pdf`, 10);
      await store.drafts.write(draftFor(pdf));
      await store.readings.write(readingFor(pdf));
      await store.readers.write(newReaderRecord(pdf));
      await keepKnown(store.pdfs, { path: `Books/${sha256.slice(0, 1)}.pdf`, size: 1000, mtime: 1 }, { ...info(10), sha256 });
      await store.teachings.write({ sha256, teaching: { version: 1, boxes: [{ parts: [{ page: 1, rect: [10, 10, 200, 300] }] }], answers: [] } });
      await store.covers.write(sha256, new ArrayBuffer(4));
      await store.recognitions.write(sha256, packOcrText(RECOGNITION));
      await store.searchIndexes.write(sha256, { version: SEARCH_INDEX_VERSION, pageCount: 0, scanned: true, pages: [] });
    }
    await store.forget(A);
    const left = [...disk.files.keys(), ...disk.binary.keys()].filter((path) => path !== `${DIR}/books.json`);
    expect(left.some((path) => path.includes(A))).toBe(false);
    expect(left.filter((path) => path.includes(B))).toHaveLength(8);
    expect([...store.getSnapshot().keys()]).toEqual([B]);
    const next = new BookStore(disk, DIR);
    await next.load();
    expect([...next.getSnapshot().keys()]).toEqual([B]);
  });
});

describe('a book\'s PDF renamed in the vault', () => {
  it('moves the entry\'s place, and the place its draft, reader record and PDF summary record, so the summary is still taken', async () => {
    const store = new BookStore(memoryAdapter(), DIR);
    const pdf = { ...bookPdf(A, 'Deep Dwellers.pdf', 10), vaultPath: 'Books/Deep Dwellers.pdf' };
    await store.drafts.write(draftFor(pdf));
    await store.readers.write(newReaderRecord(pdf));
    await keepKnown(store.pdfs, { path: 'Books/Deep Dwellers.pdf', size: 1000, mtime: 7 }, { ...info(10), sha256: A });
    await store.moved(A, 'Shelf/Dwellers.pdf');
    expect([store.entry(A)?.pdf.vaultPath, (await store.drafts.read(A))?.pdf.vaultPath, (await store.readers.read(A))?.pdf.vaultPath]).toEqual(['Shelf/Dwellers.pdf', 'Shelf/Dwellers.pdf', 'Shelf/Dwellers.pdf']);
    expect(await knownInfo(store.pdfs, A, { path: 'Shelf/Dwellers.pdf', size: 1000, mtime: 7 })).toMatchObject({ sha256: A });
  });
});

describe('the files of an install from before the entries', () => {
  function oldInstall(): ReturnType<typeof memoryAdapter> {
    const disk = memoryAdapter();
    const put = (path: string, value: unknown): void => {
      disk.files.set(`${DIR}/${path}`, `${JSON.stringify(value)}\n`);
    };
    put(`drafts/${OLD_A}.json`, OLD_DRAFT_A);
    put(`reader/${OLD_A}.json`, OLD_READER_A);
    put(`readings/${OLD_B}.json`, OLD_READING_B);
    put(`readings/${OLD_C}.json`, OLD_READING_C);
    put(`reader/${OLD_C}.json`, OLD_READER_C);
    put('book-collections.json', OLD_COLLECTIONS);
    return disk;
  }

  it('load as entries keeping every book with its title, collection, place and progress, a draft\'s collection over the one it was added to', async () => {
    const disk = oldInstall();
    const store = new BookStore(disk, DIR);
    await store.load();
    const shown = [OLD_A, OLD_B, OLD_C].map((sha256) => {
      const entry = store.entry(sha256);
      return [entry?.pdf.fileName, entry?.pdf.vaultPath, entry?.collectionId, entry?.progress];
    });
    expect(shown).toEqual([
      ['Deep Dwellers.pdf', 'Books/Deep Dwellers.pdf', 'Underdark', { kind: 'draft', statblocks: 2, withArt: 0, save: 'unsaved' }],
      ['Sky Lords.pdf', 'Books/Sky Lords.pdf', 'Skies', { kind: 'read', found: 1 }],
      ['Sea Kings.pdf', 'Old/Sea Kings.pdf', 'Seas', { kind: 'stopped', share: 0.5, found: 1 }],
    ]);
    expect(disk.files.has(`${DIR}/books.json`)).toBe(true);
  });

  it('read a whole reading the text reader of then stamped as its own, and a stopped one as the scan reader\'s it handed the book to', async () => {
    const store = new BookStore(oldInstall(), DIR);
    const [whole, stopped] = await Promise.all([store.readings.read(OLD_B), store.readings.read(OLD_C)]);
    expect([whole?.reader, whole?.skippedPages, stopped?.reader, stopped?.progress]).toEqual([
      { reader: 'text', version: 1 },
      [5],
      { reader: 'scan', version: 1, textVersion: 1 },
      { kind: 'partial', checkpoint: { nextPage: 4, boxes: [], vocabulary: [], widths: [] } },
    ]);
  });

  it('keep a draft\'s doubts word for word when it is written again', async () => {
    const disk = oldInstall();
    const store = new BookStore(disk, DIR);
    await store.drafts.update(OLD_A, (draft) => draftReducer(draft, { type: 'setFolder', folder: 'Monsters' }));
    const written = JSON.parse(disk.files.get(`${DIR}/drafts/${OLD_A}.json`) ?? '{}') as typeof OLD_DRAFT_A;
    expect([written.folder, written.statblocks.map((statblock) => statblock.flags)]).toEqual(['Monsters', OLD_DRAFT_A.statblocks.map((statblock) => statblock.flags)]);
  });

  it('write no collection file again', async () => {
    const disk = oldInstall();
    const store = new BookStore(disk, DIR);
    await store.load();
    await store.place(OLD_B, 'Elsewhere');
    expect(JSON.parse(disk.files.get(`${DIR}/book-collections.json`) ?? '{}')[OLD_B]).toBe('Skies');
    const next = new BookStore(disk, DIR);
    await next.load();
    expect(next.entry(OLD_B)?.collectionId).toBe('Elsewhere');
  });
});
