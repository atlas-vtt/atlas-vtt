import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROVIDER_ID } from '../../src/atlas/bookProvider';
import { WORKED_EVERY_MS, booksForAtlas } from '../../src/atlas/bookSyncSteps';
import { booksOf } from '../../src/atlas/atlasBooks';
import { tokenLibraryOf } from '../../src/atlas/atlasLibrary';
import { atlasWith } from '../scanJob/scanFixtures';
import { atlasSource } from '../scanJob/scanJobFixtures';
import { atlasStandIn } from '../support/atlasApi';
import { A, B, COVERS, atlasBooks, book, libraryOf, syncWithProvider, withBooks } from './bookSyncSupport';

afterEach(() => {
  vi.useRealTimers();
});

describe('the importer\'s books in Atlas\'s library', () => {
  it('are each a book of its collection, or of none, with its cover once drawn and its cover\'s shape where known', () => {
    const books = [book(A, { stage: { kind: 'draft', statblocks: 3, withArt: 0, save: 'unsaved' }, collectionId: 'c1', cover: true, aspect: 0.7 }), book(B), book('c'.repeat(64), { pdf: { kind: 'missing' }, collectionId: 'c9' })];
    expect(booksForAtlas(books, (sha256) => `covers/${sha256}.png`)).toEqual([
      { id: A, name: 'Deep Dwellers', collectionId: 'c1', coverPath: `covers/${A}.png`, pdfPath: 'Books/a.pdf', workedAt: 1, aspect: 0.7 },
      { id: B, name: 'Sky Lords', collectionId: null, coverPath: null, pdfPath: 'Books/b.pdf', workedAt: 1, aspect: null },
      { id: 'c'.repeat(64), name: 'Sky Lords', collectionId: 'c9', coverPath: null, pdfPath: null, workedAt: 1, aspect: null },
    ]);
  });

  it('registers the importer and hands every book in once, then only a book whose cover, collection or PDF changed', async () => {
    const atlas = atlasBooks();
    const library = libraryOf([book(A), book(B)]);
    const { running } = syncWithProvider(library, atlasSource(withBooks(atlas)));
    await running.idle();
    expect(atlas.provider?.id).toBe(PROVIDER_ID);
    expect(atlas.upserts.map((entry) => entry.id)).toEqual([A, B]);

    // A reading's progress changes nothing Atlas keeps: Atlas reads the line from the provider.
    library.set([book(A, { stage: { kind: 'reading', share: 0.4, found: 3 } }), book(B)]);
    await running.idle();
    expect(atlas.upserts).toHaveLength(2);

    library.set([book(A, { stage: { kind: 'draft', statblocks: 12, withArt: 0, save: 'unsaved' }, cover: true }), book(B, { stage: { kind: 'draft', statblocks: 4, withArt: 1, save: 'saved' }, collectionId: 'c2' })]);
    await running.idle();
    expect(atlas.upserts.slice(2)).toEqual([
      { id: A, name: 'Deep Dwellers', collectionId: null, coverPath: `${COVERS}/${A}.png`, pdfPath: 'Books/a.pdf', workedAt: 1, aspect: null },
      { id: B, name: 'Sky Lords', collectionId: 'c2', coverPath: null, pdfPath: 'Books/b.pdf', workedAt: 1, aspect: null },
    ]);
  });

  it('hands a book worked on in again with when, at most once per wait during a reading, and its last time once the wait is over', async () => {
    vi.useFakeTimers({ now: 100_000 });
    vi.stubGlobal('window', globalThis);
    const atlas = atlasBooks();
    const library = libraryOf([book(A, { changedAt: 50 }), book(B, { changedAt: 40 })]);
    const { running, stop } = syncWithProvider(library, atlasSource(withBooks(atlas)));
    await running.idle();
    const workedAtOf = (sha256: string): number[] => atlas.upserts.filter((entry) => entry.id === sha256).map((entry) => entry.workedAt);

    // A page every 400 ms for 12 s.
    for (let page = 1; page <= 30; page++) {
      await vi.advanceTimersByTimeAsync(400);
      library.set([book(A, { stage: { kind: 'reading', share: page / 30, found: page }, changedAt: Date.now() }), book(B, { changedAt: 40 })]);
      await running.idle();
    }
    expect(workedAtOf(A)).toEqual([50, 104_800, 109_600]);
    expect(workedAtOf(B)).toEqual([40]);

    await vi.advanceTimersByTimeAsync(WORKED_EVERY_MS);
    await running.idle();
    expect(workedAtOf(A)).toEqual([50, 104_800, 109_600, 112_000]);
    stop();
  });

  it('takes out of Atlas a book the importer forgot, never another provider\'s, and nothing before the library is read', async () => {
    const atlas = atlasBooks();
    atlas.held.set('other', { id: 'other', name: 'Theirs', collectionId: 'c1', coverPath: null, pdfPath: null, workedAt: 0, provider: 'another-plugin' });
    atlas.held.set(B, { id: B, name: 'Sky Lords', collectionId: 'c1', coverPath: null, pdfPath: null, workedAt: 0, provider: PROVIDER_ID });
    const library = libraryOf([], false);
    const { running } = syncWithProvider(library, atlasSource(withBooks(atlas)));
    await running.idle();
    expect([...atlas.held.keys()]).toEqual(['other', B]);

    library.set([book(A)]);
    await running.idle();
    expect([...atlas.held.keys()].sort()).toEqual([A, 'other']);
  });

  it('takes out of Atlas the importer\'s books it no longer holds though it holds none, Atlas reading its books only once asked', async () => {
    const stand = atlasStandIn();
    stand.books.held.set(B, { id: B, name: 'Sky Lords', collectionId: 'c1', tags: [], coverPath: null, pdfPath: null, provider: PROVIDER_ID });
    stand.books.held.set('other', { id: 'other', name: 'Theirs', collectionId: 'c1', tags: [], coverPath: null, pdfPath: null, provider: 'another-plugin' });
    const { running } = syncWithProvider(libraryOf([]), atlasSource(atlasWith({ books: booksOf(stand.api as never), tokens: tokenLibraryOf(stand.api as never) })));
    await running.idle();
    expect([...stand.books.held.keys()]).toEqual(['other']);
  });

  it('hands in every other book and takes out the stale ones where Atlas refuses one book', async () => {
    const stand = atlasStandIn();
    stand.books.held.set('c'.repeat(64), { id: 'c'.repeat(64), name: 'Gone', collectionId: 'c1', tags: [], coverPath: null, pdfPath: null, provider: PROVIDER_ID });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { running } = syncWithProvider(libraryOf([book(A, { title: '   ' }), book(B)]), atlasSource(atlasWith({ books: booksOf(stand.api as never), tokens: tokenLibraryOf(stand.api as never) })));
    await running.idle();
    expect([...stand.books.held.keys()]).toEqual([B]);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it('hands every book to an Atlas that loaded anew while a hand-in to the one before waited', async () => {
    const first = atlasStandIn();
    const books = booksOf(first.api as never)!;
    let answer = (): void => undefined;
    const waiting = new Promise<void>((resolve) => { answer = resolve; });
    const asked: string[] = [];
    const source = atlasSource(atlasWith({ books: { ...books, upsert: async (entry) => { asked.push(entry.id); await waiting; await books.upsert(entry); } } }));
    const { running } = syncWithProvider(libraryOf([book(A), book(B)]), source);
    await vi.waitFor(() => expect(asked).toEqual([A]));
    const second = atlasStandIn();
    source.set(atlasWith({ books: booksOf(second.api as never), tokens: tokenLibraryOf(second.api as never) }));
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    answer();
    await running.idle();
    expect([...second.books.held.keys()].sort()).toEqual([A, B]);
    // The hand-in to the Atlas before stops there: it would only be refused, book after book.
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('hands a book in again once it is in another collection', async () => {
    const atlas = atlasBooks();
    const library = libraryOf([book(A, { stage: { kind: 'draft', statblocks: 3, withArt: 0, save: 'unsaved' } })]);
    const { running } = syncWithProvider(library, atlasSource(withBooks(atlas)));
    await running.idle();
    library.set([book(A, { stage: { kind: 'draft', statblocks: 3, withArt: 0, save: 'unsaved' }, collectionId: 'c3' })]);
    await running.idle();
    expect(atlas.upserts.map((entry) => entry.collectionId)).toEqual([null, 'c3']);
  });

  it('registers anew and hands every book in again when Atlas loads anew, and lets go when stopped', async () => {
    const first = atlasBooks();
    const source = atlasSource(withBooks(first));
    const library = libraryOf([book(A)]);
    const { running, stop } = syncWithProvider(library, source);
    await running.idle();
    const second = atlasBooks();
    source.set(null);
    source.set(withBooks(second));
    await running.idle();
    expect([second.provider?.id, second.upserts.map((entry) => entry.id)]).toEqual([PROVIDER_ID, [A]]);
    stop();
    expect(second.provider).toBeNull();
  });
});

describe('a book Atlas\'s library and the importer place in different collections', () => {
  const held = (id: string, collectionId: string) => ({ id, name: 'Held', collectionId, tags: [], coverPath: null, pdfPath: null, provider: PROVIDER_ID });

  it('stays where Atlas has it, either way round, and the importer takes Atlas\'s collection into its entry', async () => {
    const stand = atlasStandIn();
    stand.books.held.set(A, held(A, 'c3'));
    stand.books.held.set(B, held(B, 'c1'));
    const library = libraryOf([book(A, { collectionId: 'c1' }), book(B, { collectionId: 'c3' })]);
    const { running } = syncWithProvider(library, atlasSource(atlasWith({ books: booksOf(stand.api as never), tokens: tokenLibraryOf(stand.api as never) })));
    await running.idle();
    expect([stand.books.held.get(A)?.collectionId, stand.books.held.get(B)?.collectionId, library.collectionOf(A), library.collectionOf(B)]).toEqual(['c3', 'c1', 'c3', 'c1']);
    expect(stand.books.upserts.map((each) => each.collectionId)).toEqual([null, null]);
  });

  it('follows the user moving it on Atlas\'s Books tab: the importer\'s entry names the new collection', async () => {
    const stand = atlasStandIn();
    stand.books.held.set(A, held(A, 'c1'));
    const library = libraryOf([book(A, { collectionId: 'c1' })]);
    const { running } = syncWithProvider(library, atlasSource(atlasWith({ books: booksOf(stand.api as never), tokens: tokenLibraryOf(stand.api as never) })));
    await running.idle();
    await stand.books.move(A, 'c3');
    await running.idle();
    expect([library.collectionOf(A), stand.books.held.get(A)?.collectionId]).toEqual(['c3', 'c3']);
  });

  it('goes to the importer\'s collection where Atlas does not hold it yet, or where the user chose another collection in the importer since', async () => {
    const stand = atlasStandIn();
    stand.books.held.set(A, held(A, 'c1'));
    const library = libraryOf([book(A, { collectionId: 'c1' }), book(B, { collectionId: 'c3' })]);
    const { running } = syncWithProvider(library, atlasSource(atlasWith({ books: booksOf(stand.api as never), tokens: tokenLibraryOf(stand.api as never) })));
    await running.idle();
    expect(stand.books.held.get(B)?.collectionId).toBe('c3');
    library.set([book(A, { collectionId: 'c3' }), book(B, { collectionId: 'c3' })]);
    await running.idle();
    expect(stand.books.held.get(A)?.collectionId).toBe('c3');
  });

  it('keeps user choice until trailing books.list() confirms placement rather than clearing it on optimistic mutation', async () => {
    const atlas = atlasBooks();
    atlas.held.set(A, { id: A, name: 'Deep Dwellers', collectionId: 'c1', coverPath: null, pdfPath: 'Books/a.pdf', workedAt: 1, provider: PROVIDER_ID });
    const library = libraryOf([book(A, { collectionId: 'c1' }), book(B, { collectionId: 'c1' })]);
    const origUpsert = atlas.upsert;
    let firstOverride = true;
    atlas.upsert = async (entry) => {
      // Simulate Atlas refusing/ignoring the first collection change for A and leaving it in c1 until confirmed.
      if (entry.id === A && entry.collectionId === 'c3' && firstOverride) {
        firstOverride = false;
        atlas.upserts.push(entry);
        return;
      }
      await origUpsert(entry);
    };
    const { running } = syncWithProvider(library, atlasSource(withBooks(atlas)));
    await running.idle();

    // User moves A to c3 in the importer while B also changes so another step runs before the trailing books.list().
    library.set([book(A, { collectionId: 'c3' }), book(B, { collectionId: 'c1', cover: true })]);
    await running.idle();

    expect(library.collectionOf(A)).toBe('c3');
    expect(atlas.held.get(A)?.collectionId).toBe('c3');
  });
});

describe('the names Atlas gives the importer\'s books', () => {
  it('are read again when the panels ask, Atlas telling of no rename, also where the list under way was made before the rename', async () => {
    const atlas = atlasBooks();
    const library = libraryOf([book(A, { collectionId: 'c1' })]);
    const { running, names } = syncWithProvider(library, atlasSource(withBooks(atlas)));
    await running.idle();
    const rename = (name: string): void => {
      const held = atlas.held.get(A);
      if (held) atlas.held.set(A, { ...held, name });
    };
    rename('My bestiary');
    await running.idle();
    expect(names.name(A)).toBe('Deep Dwellers');
    names.ask();
    await running.idle();
    expect(names.name(A)).toBe('My bestiary');

    // A list Atlas made before the next rename answers only after the panels asked.
    const list = atlas.list;
    const held: { answer?: () => void } = {};
    atlas.list = () => {
      const made = list();
      return new Promise((resolve) => { held.answer = () => resolve(made); });
    };
    library.set([book(A, { collectionId: 'c1', changedAt: 2 })]);
    await vi.waitFor(() => expect(held.answer).toBeDefined());
    rename('The bestiary');
    names.ask();
    atlas.list = list;
    held.answer?.();
    await running.idle();
    expect(names.name(A)).toBe('The bestiary');
  });
});
