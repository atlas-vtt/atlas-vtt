import { beforeAll, describe, expect, it, vi } from 'vitest';
import { bookMenu, bookProvider, bookStatus, PROVIDER_ID, type ProviderImporter } from '../../src/atlas/bookProvider';
import { BookAdds } from '../../src/library/bookAdds';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import type { LibraryBook } from '../../src/library/libraryModel';
import type { BookStore } from '../../src/store/bookStore';
import { book } from '../scanJob/bookSaveSupport';
import { storeOn } from '../scanJob/scanJobFixtures';
import { noJobs, pdfVault } from '../library/librarySupport';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const SHA = 'a'.repeat(64);

const ways = () => ({ readAgain: vi.fn(), reveal: vi.fn(), find: vi.fn() });

describe('a book as Atlas shows it', () => {
  it('says the library\'s line, and how far a reading has come only while it runs', () => {
    const pdf = { kind: 'vault', path: 'Books/A.pdf' } as const;
    expect(bookStatus({ stage: { kind: 'reading', share: 0.426, found: 3 }, unopened: false, pdf })).toEqual({ line: 'Reading · 43 %', progress: 0.426 });
    expect(bookStatus({ stage: { kind: 'draft', statblocks: 48, withArt: 10, save: 'changed' }, unopened: false, pdf })).toEqual({ line: '48 statblocks · 10 with art · Changes since importing', progress: null });
  });

  it('says a book added and not opened since is new, in a build that extracts statblocks and in one that does not', () => {
    const pdf = { kind: 'session' } as const;
    expect(bookStatus({ stage: { kind: 'unread' }, unopened: true, pdf })).toEqual({ line: 'Not searched for statblocks', progress: null, unopened: true });
    expect(bookStatus({ stage: { kind: 'reading', share: 0.5, found: 1 }, unopened: true, pdf }, false)).toEqual({ line: '', progress: null, unopened: true });
    expect(bookStatus({ stage: { kind: 'unread' }, unopened: false, pdf }, false)).toEqual({ line: '', progress: null });
  });

  it('says first that a book\'s PDF is missing, before the opening that would tell, in a build that extracts statblocks and in one that does not', () => {
    const pdf = { kind: 'missing', was: 'Books/A.pdf' } as const;
    expect(bookStatus({ stage: { kind: 'draft', statblocks: 48, withArt: 10, save: 'changed' }, unopened: false, pdf }).line).toBe('PDF missing · 48 statblocks · 10 with art · Changes since importing');
    expect(bookStatus({ stage: { kind: 'unread' }, unopened: false, pdf }, false).line).toBe('PDF missing');
  });

  it('offers Read again only without a draft, Show PDF in vault while it is there, Find PDF while it is missing', () => {
    const titles = (stage: LibraryBook['stage'], pdf: LibraryBook['pdf']): string[] => bookMenu({ stage, pdf }, ways()).map((item) => item.title);
    expect(titles({ kind: 'read', found: 3 }, { kind: 'vault', path: 'Books/A.pdf' })).toEqual(['Read again', 'Show PDF in vault']);
    expect(titles({ kind: 'read', found: 0 }, { kind: 'session' })).toEqual(['Read again']);
    expect(titles({ kind: 'draft', statblocks: 3, withArt: 0, save: 'unsaved' }, { kind: 'vault', path: 'Books/A.pdf' })).toEqual(['Show PDF in vault']);
    expect(titles({ kind: 'stopped', share: 0.5, found: 1 }, { kind: 'missing' })).toEqual(['Find PDF']);

    const taken = ways();
    bookMenu({ stage: { kind: 'read', found: 3 }, pdf: { kind: 'vault', path: 'Books/A.pdf' } }, taken).forEach((item) => item.run());
    expect([taken.readAgain.mock.calls.length, taken.reveal.mock.calls]).toEqual([1, [['Books/A.pdf']]]);
  });
});

describe('the importer as Atlas\'s book provider', () => {
  async function importer(): Promise<{ provider: ReturnType<typeof bookProvider>; parts: ProviderImporter & Record<'showBook' | 'openAt' | 'findPdf', ReturnType<typeof vi.fn>>; books: BookStore; adds: BookAdds; views: Record<'canOpenView' | 'openView' | 'stashPage', ReturnType<typeof vi.fn>> }> {
    const books = storeOn();
    await books.drafts.write({ ...book(), pdf: { ...book().pdf, sha256: SHA } });
    const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions: noJobs(), vault: () => pdfVault({}), coverOf: async (_sha, data) => data });
    await library.load();
    const adds = new BookAdds();
    const views = { canOpenView: vi.fn(() => false), openView: vi.fn(() => true), stashPage: vi.fn(() => () => undefined) };
    const parts = {
      library, sessions: noJobs(), adds,
      showBook: vi.fn(async () => undefined), openAt: vi.fn(async () => undefined), addToAtlas: vi.fn(), addBook: vi.fn(async () => undefined), openBook: vi.fn(async () => null),
      revealPdf: vi.fn(), findPdf: vi.fn(), forgetBook: vi.fn(async () => undefined), bookOverlay: views,
    } as unknown as ProviderImporter & Record<'showBook' | 'openAt' | 'findPdf', ReturnType<typeof vi.fn>>;
    return { provider: bookProvider(parts), parts, books, adds, views };
  }

  it('is registered under the importer\'s id', async () => {
    expect((await importer()).provider.id).toBe(PROVIDER_ID);
  });

  it('searches the books\' text in Atlas\'s box only where it has searches to show there, and hands back their remover', async () => {
    const { parts } = await importer();
    expect(bookProvider(parts).search).toBeUndefined();
    const removed = vi.fn();
    const searches = { search: vi.fn(() => removed) };
    const host = {} as HTMLElement;
    const remove = bookProvider(parts, null, searches).search?.('lantern', 'Monsters', host);
    expect(searches.search).toHaveBeenCalledWith('lantern', 'Monsters', host);
    expect(remove).toBe(removed);
  });

  it('exposes book bookmarks only when a bookmarks reader is supplied', async () => {
    const { parts } = await importer();
    expect(bookProvider(parts).bookmarks).toBeUndefined();
    const list = [{ bookId: SHA, page: 3, name: 'Dungeon Entrance' }];
    const bookmarks = vi.fn(async () => list);
    expect(await bookProvider(parts, null, null, null, bookmarks).bookmarks?.()).toEqual(list);
    expect(bookmarks).toHaveBeenCalledTimes(1);
  });

  it('opens a book from where Atlas says its cover stood, and from nowhere for what is no box', async () => {
    const { provider, parts } = await importer();
    provider.open(SHA, { x: 120, y: 240, width: 150, height: 194 });
    for (const junk of [{ x: 1, y: 2, width: 0, height: 4 }, { x: '1', y: 2, width: 3, height: 4 }, 'card', { x: Number.NaN, y: 0, width: 1, height: 1 }]) provider.open(SHA, junk);
    expect(parts.showBook.mock.calls).toEqual([[SHA, { x: 120, y: 240, width: 150, height: 194 }], ...Array.from({ length: 4 }, () => [SHA, null])]);
  });

  it('opens a book, its PDF missing too, adds and takes dropped PDFs for a collection, and forgets', async () => {
    const { provider, parts } = await importer();
    // The vault holds no PDF of the book: its panel says so (`BookPage`), and offers to find it.
    await parts.library.whereIs(SHA);
    provider.open(SHA);
    provider.openAt?.(SHA, 'page=2');
    expect([parts.showBook.mock.calls, parts.openAt.mock.calls, parts.findPdf.mock.calls]).toEqual([[[SHA, null]], [[SHA, 'page=2']], []]);
    provider.open('b'.repeat(64));
    expect(parts.showBook).toHaveBeenCalledWith('b'.repeat(64), null);
    provider.add('c1');
    expect(parts.addToAtlas).toHaveBeenCalledWith('c1');
    const pdf = new File(['%PDF'], 'Sky Lords.pdf', { type: 'application/pdf' });
    provider.drop(pdf, 'c2');
    expect(parts.addBook).toHaveBeenCalledWith(pdf, 'c2');
    await provider.forget(SHA);
    expect(parts.forgetBook).toHaveBeenCalledWith(SHA);
  });

  it('offers Open in another view first while a view shows the book and another may open, and opens it at the page of the view used last', async () => {
    const { provider, parts, views } = await importer();
    await parts.library.whereIs(SHA);
    const titles = (): string[] => provider.menu(SHA).map((item) => item.title);
    const shut = titles();
    views.canOpenView.mockReturnValue(true);
    const shown = titles();
    const [row] = provider.menu(SHA);
    row!.run();
    expect([shut, shown, row!.icon, views.canOpenView.mock.calls[0], views.openView.mock.calls]).toEqual([
      ['Find PDF'], ['Open in another view', 'Find PDF'], 'copy-plus', [SHA], [[SHA, null]],
    ]);
  });

  it('lists the adds whose collection is known, the one under way first, and tells Atlas as they change', async () => {
    const { provider, adds } = await importer();
    const heard = vi.fn();
    const stop = provider.subscribe(heard);
    let finish = (): void => undefined;
    const first = adds.add('Deep Dwellers', 'c1', (steps) => new Promise<void>((resolve) => {
      steps.step(0.85, { id: SHA, aspect: 0.7 });
      finish = resolve;
    }));
    void adds.add('Sky Lords', null, async () => undefined);
    void adds.add('Tomb Atlas', 'c2', async () => undefined);
    expect(provider.pending()).toEqual([
      { key: 'add-1', name: 'Deep Dwellers', collectionId: 'c1', progress: null, bookId: null, aspect: null },
      { key: 'add-3', name: 'Tomb Atlas', collectionId: 'c2', progress: null, bookId: null, aspect: null },
    ]);
    await vi.waitFor(() => expect(provider.pending()[0]).toMatchObject({ progress: 0.85, bookId: SHA, aspect: 0.7 }));
    expect(heard.mock.calls.length).toBeGreaterThan(0);
    finish();
    await first;
    await vi.waitFor(() => expect(provider.pending()).toEqual([]));
    stop();
  });

  it('forwards stashPage to bookOverlay and returns its remover', async () => {
    const { provider, views } = await importer();
    const remove = vi.fn();
    views.stashPage.mockReturnValue(remove);
    const req = { bookId: SHA, label: 'Page 12', thumbnail: 'data:image/jpeg;base64,x', onShow: vi.fn(), onClose: vi.fn() };
    const returned = provider.stashPage?.(req);
    expect(views.stashPage).toHaveBeenCalledWith(req);
    expect(returned).toBe(remove);
  });
});
