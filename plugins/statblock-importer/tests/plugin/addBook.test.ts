import { BookLives } from '../../src/book/BookLives';
import type { Plugin } from 'obsidian';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { booksForAtlas } from '../../src/atlas/bookSyncSteps';
import { BookLibrary } from '../../src/library/BookLibrary';
import { placeAdded, type AddedBook } from '../../src/library/bookPlacing';
import { Covers } from '../../src/library/covers';
import { Importer, type ImporterParts } from '../../src/plugin/Importer';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import type { BookSession } from '../../src/book/BookSession';
import type { BookSessions } from '../../src/book/BookSessions';
import { noJobs, pdfVault } from '../library/librarySupport';
import { book } from '../scanJob/bookSaveSupport';
import { bookOver } from '../scanJob/scanBookSupport';
import { atlasWith } from '../scanJob/scanFixtures';
import { atlasSource, storeOn } from '../scanJob/scanJobFixtures';
import { sessionStandIn } from '../support/sessionStandIn';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { vaultFile } from '../support/importerRig';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const SHA = 'a'.repeat(64);

/**
 * The importer with a book already in the library, its draft in the collection `Old bestiaries`: opening its PDF again
 * makes the session's job of it, which holds that draft.
 */
async function importerWithBook(): Promise<{ importer: Importer; shown: ReturnType<typeof vi.fn>; collectionForAtlas: () => string | null | undefined; draftCollection: () => string | null | undefined; edit: (action: DraftAction) => void }> {
  const books = storeOn();
  const draft = draftReducer({ ...book(), pdf: { ...book().pdf, sha256: SHA } }, { type: 'chooseCollection', collectionId: 'Old bestiaries' });
  await books.drafts.write(draft);
  const jobs: BookSession[] = [];
  const listeners = new Set<() => void>();
  const open = bookOver(draft);
  const fields = { fileName: 'Monster book.pdf', sha256: SHA, sessionId: 'scan-1', extractable: true, source: { kind: 'file', name: 'Monster book.pdf' }, createdAt: Date.now(), document: { pageSize: () => ({ width: 600, height: 800 }), pagePicture: async () => new ArrayBuffer(8) } };
  const job = sessionStandIn(fields, { store: open.store, extraction: { book: open.book } }).session;
  const sessions = {
    lives: new BookLives(),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    all: () => jobs,
    get: (sessionId: string) => jobs.find((each) => each.sessionId === sessionId) ?? null,
    forBook: (sha256: string) => jobs.find((each) => each.sha256 === sha256) ?? null,
    forVaultFile: () => null,
    probe: async () => {
      if (!jobs.includes(job)) jobs.push(job);
      for (const listener of listeners) listener();
      return job;
    },
  } as unknown as BookSessions;
  const covers = new Covers(books.covers);
  const library = new BookLibrary({ books, covers, sessions, vault: () => pdfVault({}), coverOf: async (_sha, data) => data });
  // An Atlas with views, which a book opens over; which view is not looked at here.
  const atlas = atlasSource(atlasWith({ views: { overlayHost: async () => null } }));
  const plugin = { app: { workspace: { getLeavesOfType: () => [] } }, manifest: { version: '1.0.0' } } as unknown as Plugin;
  const importer = unloadAfterTest(new Importer(plugin, { sessions, library, covers, atlas } as unknown as ImporterParts), library);
  const shown = vi.spyOn(importer, 'showBook').mockResolvedValue(undefined);
  await library.load();
  return {
    importer,
    shown,
    collectionForAtlas: () => booksForAtlas(library.getSnapshot().books, () => '').find((each) => each.id === SHA)?.collectionId,
    draftCollection: () => open.store.getState().draft?.collectionId,
    edit: (action) => open.book.edit(action),
  };
}

const pdf = (): File => new File(['%PDF'], 'Monster book.pdf', { type: 'application/pdf' });

describe('a book the library already holds, imported again', () => {
  it('into another collection moves there, its draft included, so Atlas shows it in the collection it was imported into, and is not opened', async () => {
    const { importer, shown, collectionForAtlas, draftCollection } = await importerWithBook();
    await importer.addBook(vaultFile('Books/Monster book.pdf'), 'Witchwood');
    await vi.waitFor(() => expect([collectionForAtlas(), draftCollection()]).toEqual(['Witchwood', 'Witchwood']));
    expect(shown).not.toHaveBeenCalled();
  });

  it('through its import dialog moves there, though the draft is changed again at once', async () => {
    const { importer, collectionForAtlas, draftCollection, edit } = await importerWithBook();
    await importer.openFiles([pdf()]);
    await vi.waitFor(() => expect(collectionForAtlas()).toBe('Old bestiaries'));
    edit({ type: 'chooseCollection', collectionId: 'Witchwood' });
    edit({ type: 'chooseScope', scope: 'tokens' });
    await vi.waitFor(() => expect([collectionForAtlas(), draftCollection()]).toEqual(['Witchwood', 'Witchwood']));
  });

  it('only to open it stays in its collection', async () => {
    const { importer, collectionForAtlas, draftCollection } = await importerWithBook();
    await importer.openFiles([pdf()]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect([collectionForAtlas(), draftCollection()]).toEqual(['Old bestiaries', 'Old bestiaries']);
  });
});

describe('what the user is told of a PDF added to a collection', () => {
  async function placedIn(collectionId: string | null, sha256 = SHA, chose: string[] = []): Promise<AddedBook | null> {
    const books = storeOn();
    await books.drafts.write(draftReducer({ ...book(), pdf: { ...book().pdf, sha256: SHA } }, { type: 'chooseCollection', collectionId }));
    const sessions = noJobs();
    const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions, vault: () => pdfVault({}), coverOf: async (_sha, data) => data });
    await library.load();
    library.onChoice((chosen) => chose.push(chosen));
    const job = { sessionId: 'job', sha256 };
    const added = { ...sessions, get: (sessionId: string) => (sessionId === job.sessionId ? job : null) } as unknown as BookSessions;
    return placeAdded(library, added, { job, before: library.getSnapshot().books, collectionId: 'Witchwood', ticket: sessions.lives.ticket() });
  }

  it('says that a book the library held in another collection, or in none named, is in this one now', async () => {
    expect(await placedIn('Old bestiaries')).toEqual({ moved: { title: 'Deep Dwellers' } });
    expect((await placedIn(null))?.moved).toEqual({ title: 'Deep Dwellers' });
  });

  it('says nothing of a new book, nor of one already in that collection, which counts as the user\'s choice all the same', async () => {
    const chose: string[] = [];
    expect([await placedIn('Witchwood', SHA, chose), chose]).toEqual([{ moved: null }, [SHA]]);
    expect(await placedIn('Old bestiaries', 'c'.repeat(64))).toEqual({ moved: null });
  });
});
