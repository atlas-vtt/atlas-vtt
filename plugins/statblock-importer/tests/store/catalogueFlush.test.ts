import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftPdfOf } from '../../src/book/pdfRecord';
import { BookSessions } from '../../src/book/BookSessions';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { BookStore, WORKED_WRITE_EVERY_MS } from '../../src/store/bookStore';
import type { WorkerClients } from '../../src/plugin/WorkerClients';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import { bookPdf, fiveE, memoryAdapter, memoryApp } from '../scanJob/scanFixtures';
import { atlasSource, fakeClient, memoryLastSystem, PLUGIN_DIR, scanInfo, TEXTS } from '../scanJob/scanJobFixtures';

const SHA = 'b'.repeat(64);
const PDF = bookPdf(SHA, 'Bestiary.pdf', 8);

function draft(folder = 'Bestiary'): BookDraft {
  return draftOf(PDF, [fiveE(1, 'Aboleth')], { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder });
}

function readCatalogue(disk: ReturnType<typeof memoryAdapter>): { books: { pdf: { sha256: string }; collectionId: string | null; workedAt: number }[] } {
  return JSON.parse(disk.files.get(`${PLUGIN_DIR}/books.json`) ?? '{"books":[]}') as {
    books: { pdf: { sha256: string }; collectionId: string | null; workedAt: number }[];
  };
}

beforeEach(() => {
  vi.stubGlobal('window', globalThis);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(WORKED_WRITE_EVERY_MS * 10);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('deferred catalogue writes and flushes', () => {
  it('writes books.json immediately when a draft is written to an unloaded store, leaving no dangling timer', async () => {
    const disk = memoryAdapter();
    const store = new BookStore(disk, PLUGIN_DIR);
    await store.drafts.write(draft());
    expect(readCatalogue(disk).books.map((entry) => entry.workedAt)).toEqual([WORKED_WRITE_EVERY_MS * 10]);
    expect([store.hasPending, vi.getTimerCount()]).toEqual([false, 0]);
  });

  it('defers same-progress draft workedAt writes and flushes them on the next catalogue write', async () => {
    const disk = memoryAdapter();
    const store = new BookStore(disk, PLUGIN_DIR);
    await store.load();
    await store.drafts.write(draft());

    let catalogueWrites = 0;
    const origWrite = disk.write.bind(disk);
    disk.write = async (path, data) => {
      if (path.startsWith(`${PLUGIN_DIR}/books.json`)) catalogueWrites++;
      await origWrite(path, data);
    };

    const base = Date.now();
    for (let step = 1; step <= 10; step++) {
      vi.setSystemTime(base + step * 100);
      await store.drafts.write(draft(`Folder ${step}`));
    }
    expect([catalogueWrites, store.hasPending, vi.getTimerCount()]).toEqual([0, true, 1]);

    // Next write to books.json carries the latest deferred workedAt and clears the timer.
    await store.place(SHA, 'c1');
    expect([catalogueWrites, store.hasPending, vi.getTimerCount()]).toEqual([1, false, 0]);
    expect(readCatalogue(disk).books[0]).toMatchObject({ collectionId: 'c1', workedAt: base + 1_000 });

    // A non-work draft update with unchanged progress neither writes books.json nor arms a timer.
    await store.drafts.update(SHA, (current) => ({ ...current, folder: 'Renamed' }));
    expect([catalogueWrites, store.hasPending, vi.getTimerCount()]).toEqual([1, false, 0]);
  });

  it('flushes deferred and in-flight catalogue writes before flush() and close() resolve', async () => {
    const disk = memoryAdapter();
    const store = new BookStore(disk, PLUGIN_DIR);
    await store.load();
    await store.drafts.write(draft());

    // Defer a workedAt update, then flush() must write it before resolving.
    const t1 = Date.now() + 500;
    vi.setSystemTime(t1);
    await store.drafts.write(draft('Edited'));
    expect(store.hasPending).toBe(true);
    await store.flush();
    expect([store.hasPending, vi.getTimerCount(), readCatalogue(disk).books[0]?.workedAt]).toEqual([false, 0, t1]);

    // Hold an in-flight catalogue write on disk and verify close() waits for it to finish.
    let releaseWrite = (): void => undefined;
    const hold = new Promise<void>((resolve) => { releaseWrite = resolve; });
    const origWrite = disk.write.bind(disk);
    let intercepted = false;
    disk.write = async (path, data) => {
      if (!intercepted && path.startsWith(`${PLUGIN_DIR}/books.json`)) {
        intercepted = true;
        await hold;
      }
      await origWrite(path, data);
    };

    const t2 = t1 + 10_000;
    vi.setSystemTime(t2);
    const inFlight = store.place(SHA, 'c2');
    await Promise.resolve();
    let closed = false;
    const closing = store.close(Promise.resolve()).then(() => { closed = true; });
    await Promise.resolve();
    await Promise.resolve();
    expect(closed).toBe(false);

    releaseWrite();
    await Promise.all([inFlight, closing]);
    expect([closed, store.hasPending, vi.getTimerCount()]).toEqual([true, false, 0]);
    expect(readCatalogue(disk).books[0]).toMatchObject({ collectionId: 'c2', workedAt: t1 });
  });

  it('flushes a deferred catalogue write before a closing BookSession resolves dispose()', async () => {
    const disk = memoryAdapter();
    const books = new BookStore(disk, PLUGIN_DIR);
    await books.load();
    const pdf = draftPdfOf(scanInfo(4), 'Bestiary.pdf', { kind: 'vault', path: 'Books/Bestiary.pdf' });
    await books.drafts.write(draftOf(pdf, [], { templateId: null, createMode: 'new', folder: 'Bestiary' }));
    const workers = { create: (): PdfWorkerClient => fakeClient(scanInfo(4)).client, release: () => undefined } as unknown as WorkerClients;
    const sessions = new BookSessions({
      app: memoryApp().app, workers, books, atlas: atlasSource(),
      stampOf: () => null, unopened: () => undefined, ...TEXTS, lastSystem: memoryLastSystem(), extracts: false,
    });
    const job = await sessions.probe('Bestiary.pdf', { kind: 'vault', path: 'Books/Bestiary.pdf' }, () => Promise.resolve(new ArrayBuffer(4)));
    if (!job) throw new Error('Book did not open.');
    const work = job.open();
    const editedAt = Date.now() + 800;
    vi.setSystemTime(editedAt);
    work.book.edit({ type: 'addToken', name: 'Guard', crop: { page: 0, rect: [10, 10, 80, 80] } });
    await work.book.flush();
    expect(books.hasPending).toBe(true);

    await job.dispose();
    expect([books.hasPending, vi.getTimerCount()]).toEqual([false, 0]);
    expect(readCatalogue(disk).books[0]?.workedAt).toBe(editedAt);
  });
});
