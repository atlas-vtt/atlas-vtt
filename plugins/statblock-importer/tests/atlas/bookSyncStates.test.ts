import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { booksOf } from '../../src/atlas/atlasBooks';
import { tokenLibraryOf } from '../../src/atlas/atlasLibrary';
import { PROVIDER_ID } from '../../src/atlas/bookProvider';
import { REST_FIRST_MS } from '../../src/atlas/bookSyncSteps';
import { atlasWith } from '../scanJob/scanFixtures';
import { atlasSource } from '../scanJob/scanJobFixtures';
import { atlasStandIn, type AtlasStandIn, type BookSummary } from '../support/atlasApi';
import { GENERIC_ROLES } from '../support/atlasStandInLibrary';
import { A, B, book, libraryOf, syncWithProvider } from './bookSyncSupport';

const held = (id: string, collectionId: string): BookSummary => ({ id, name: 'Held', collectionId, tags: [], coverPath: null, pdfPath: null, provider: PROVIDER_ID });

type Books = AtlasStandIn['api']['books'];

/** The importer's watch over `stand`, as the sync reads Atlas's books and collections; `books` where the test stands in for some of its calls. */
const sourceOf = (stand: AtlasStandIn, books: Books = stand.api.books): ReturnType<typeof atlasSource> => atlasSource(atlasWith({ books: booksOf({ books } as never), tokens: tokenLibraryOf(stand.api as never) }));

/** Atlas's `books` whose `list` answers only once the test lets it, as Atlas answers once it has read its books file. */
function heldList(stand: AtlasStandIn): { books: Books; asked: () => number; answer: () => void } {
  let asked = 0;
  let answer = (): void => undefined;
  const answered = new Promise<void>((resolve) => { answer = resolve; });
  const list = async (): ReturnType<Books['list']> => {
    asked += 1;
    await answered;
    return stand.api.books.list();
  };
  return { books: { ...stand.api.books, list }, asked: () => asked, answer };
}

afterEach(() => { vi.restoreAllMocks(); });

/**
 * Lets a refused call's rest be over at once: the sync's clock goes on as time passes, Atlas answering a task later, and
 * leaps the first rest.
 */
async function restOver(): Promise<void> {
  await vi.advanceTimersByTimeAsync(REST_FIRST_MS);
}

/** The sync's clock from now on in this test, for `restOver`. */
function syncClock(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], shouldAdvanceTime: true });
  onTestFinished(() => { vi.useRealTimers(); });
}

describe('the user\'s collection for a book, between the importer and Atlas', () => {
  it('stays the user\'s choice where Atlas could not write it, and goes to Atlas once it can, though nothing else changes', async () => {
    syncClock();
    const stand = atlasStandIn();
    stand.books.held.set(A, held(A, 'c1'));
    const library = libraryOf([book(A, { collectionId: 'c1' })]);
    const { running } = syncWithProvider(library, sourceOf(stand));
    await running.idle();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stand.books.failWrites(true);
    library.set([book(A, { collectionId: 'c3' })]);
    await running.idle();
    stand.books.failWrites(false);
    await restOver();
    await running.idle();
    expect([stand.books.held.get(A)?.collectionId, library.collectionOf(A)]).toEqual(['c3', 'c3']);
  });

  it('is Atlas\'s where Atlas moved the book while the importer was away', async () => {
    const stand = atlasStandIn();
    stand.books.held.set(A, held(A, 'c3'));
    const library = libraryOf([book(A, { collectionId: 'c1' })]);
    const { running } = syncWithProvider(library, sourceOf(stand));
    await running.idle();
    expect([stand.books.held.get(A)?.collectionId, library.collectionOf(A)]).toEqual(['c3', 'c3']);
  });
});

describe('the importer\'s books in Atlas, as the importer holds them when Atlas has listed its own', () => {
  it('hand in no book the user forgot while Atlas read its books', async () => {
    const stand = atlasStandIn();
    const list = heldList(stand);
    const library = libraryOf([book(A), book(B)]);
    const { running } = syncWithProvider(library, sourceOf(stand, list.books));
    await vi.waitFor(() => expect(list.asked()).toBe(1));
    library.set([book(A)]);
    list.answer();
    await running.idle();
    expect([stand.books.upserts.map((each) => each.id), [...stand.books.held.keys()]]).toEqual([[A], [A]]);
  });

  it('take out every other stale book where Atlas could not take out one, and that one once its rest is over, though nothing changes', async () => {
    const stand = atlasStandIn();
    const [X, Y] = ['x'.repeat(64), 'y'.repeat(64)];
    stand.books.held.set(X, held(X, 'c1'));
    stand.books.held.set(Y, held(Y, 'c1'));
    let refuse = X;
    const remove = async (id: string): Promise<void> => {
      stand.books.failWrites(id === refuse);
      try {
        await stand.api.books.remove(id);
      } finally {
        stand.books.failWrites(false);
      }
    };
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    syncClock();
    const library = libraryOf([book(A)]);
    const { running } = syncWithProvider(library, sourceOf(stand, { ...stand.api.books, remove }));
    await running.idle();
    expect([[...stand.books.held.keys()], error.mock.calls.length]).toEqual([[X, A], 1]);
    refuse = '';
    await restOver();
    await running.idle();
    expect([...stand.books.held.keys()]).toEqual([A]);
  });

  it('go to an Atlas that loaded anew while the Atlas before never answered its list', async () => {
    const first = atlasStandIn();
    let asked = 0;
    const list = (): ReturnType<Books['list']> => {
      asked += 1;
      return new Promise(() => undefined);
    };
    const source = sourceOf(first, { ...first.api.books, list });
    const { running } = syncWithProvider(libraryOf([book(A), book(B)]), source);
    await vi.waitFor(() => expect(asked).toBe(1));
    const second = atlasStandIn();
    source.set(atlasWith({ books: booksOf(second.api as never) }));
    await vi.waitFor(() => expect([...second.books.held.keys()].sort()).toEqual([A, B]));
    await expect(Promise.race([running.idle().then(() => 'idle'), new Promise((resolve) => { setTimeout(resolve, 200, 'waiting'); })])).resolves.toBe('idle');
  });
});

describe('the importer\'s books where Atlas cannot reach its books file', () => {
  it('are handed in, and the stale ones taken out, once Atlas reaches it again, though nothing changes, nothing done before', async () => {
    const stand = atlasStandIn();
    const X = 'x'.repeat(64);
    stand.books.held.set(X, held(X, 'c1'));
    stand.books.held.set(A, held(A, 'c3'));
    stand.books.failReads(true);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    syncClock();
    const library = libraryOf([book(A, { collectionId: 'c1' }), book(B)]);
    const { running, names } = syncWithProvider(library, sourceOf(stand));
    await running.idle();
    expect([stand.books.upserts, [...stand.books.held.keys()], library.collectionOf(A), names.name(A)]).toEqual([[], [X, A], 'c1', null]);
    expect(error).toHaveBeenCalled();
    stand.books.failReads(false);
    await restOver();
    await running.idle();
    expect([...stand.books.held.keys()].sort()).toEqual([A, B]);
    // Atlas's place stands for the book it held: the first list that reached it is the first with this Atlas. Its name is
    // the importer's once handed in, which the user has not renamed in Atlas.
    expect([stand.books.held.get(A)?.collectionId, library.collectionOf(A), names.name(A)]).toEqual(['c3', 'c3', 'Deep Dwellers']);
  });
});

describe('a book Atlas has the importer forget while a sync hands books in', () => {
  it('is not handed in again after the book before it went in', async () => {
    const stand = atlasStandIn();
    let release = (): void => undefined;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    let asked = 0;
    const upsert = async (entry: Parameters<Books['upsert']>[0]): Promise<void> => {
      if (entry.id === A) {
        asked += 1;
        await waiting;
      }
      return stand.api.books.upsert(entry);
    };
    const library = libraryOf([book(A), book(B)]);
    const { running } = syncWithProvider(library, sourceOf(stand, { ...stand.api.books, upsert }));
    await vi.waitFor(() => expect(asked).toBe(1));
    // Atlas deleted B's collection: B left its library, and the importer forgets B (Atlas does not wait for that).
    library.set([book(A)]);
    release();
    await running.idle();
    expect([stand.books.upserts.map((each) => each.id), [...stand.books.held.keys()]]).toEqual([[A], [A]]);
  });
});

describe('a change of the user\'s while a refused call rests', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('ends the wait each time: a book put in another collection again goes in at once', async () => {
    // The clock stands still: a rest never ends of itself.
    vi.useFakeTimers({ toFake: ['Date'] });
    const stand = atlasStandIn();
    stand.library.add({ id: 'c4', name: 'Crypt', systemId: null, statblockRoles: GENERIC_ROLES });
    stand.books.held.set(A, held(A, 'c1'));
    const library = libraryOf([book(A, { collectionId: 'c1' })]);
    const { running } = syncWithProvider(library, sourceOf(stand));
    await running.idle();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stand.books.failWrites(true);
    // The user picks a collection in the Import dialog twice; the first goes to Atlas when Atlas cannot write.
    library.set([book(A, { collectionId: 'c3' })]);
    await running.idle();
    stand.books.failWrites(false);
    library.set([book(A, { collectionId: 'c4' })]);
    await running.idle();
    expect([stand.books.held.get(A)?.collectionId, library.collectionOf(A)]).toEqual(['c4', 'c4']);
  });

  it('ends the wait: a book added once Atlas reaches its books file again goes in at once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.stubGlobal('window', globalThis);
    const stand = atlasStandIn();
    stand.books.failReads(true);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const library = libraryOf([book(A)]);
    const { running } = syncWithProvider(library, sourceOf(stand));
    // Refused three times in a row: the list rests 4 s.
    for (let refusal = 0; refusal < 3; refusal++) {
      await vi.advanceTimersByTimeAsync(refusal === 0 ? 10 : 2_100 * refusal);
      await running.idle();
    }
    stand.books.failReads(false);
    library.set([book(A), book(B)]);
    await vi.advanceTimersByTimeAsync(50);
    expect([...stand.books.held.keys()].sort()).toEqual([A, B]);
  });
});

describe('where Atlas says a book went', () => {
  const told = async (by: 'user' | 'atlas' | undefined): Promise<(string | null)[]> => {
    const stand = atlasStandIn();
    stand.books.held.set(A, held(A, 'c1'));
    const library = libraryOf([book(A, { collectionId: 'c1' })]);
    const { running } = syncWithProvider(library, sourceOf(stand));
    await running.idle();
    // The user chose c3 in the importer; before it reaches Atlas, Atlas says the book is in c2.
    library.set([book(A, { collectionId: 'c3' })]);
    stand.books.provider()?.collectionChanged(A, 'c2', by as 'user');
    return [library.collectionOf(A)];
  };

  it('stands behind a book the user added to the collection its entry named already, while Atlas, away, held it in another', async () => {
    const stand = atlasStandIn();
    stand.books.held.set(A, held(A, 'c3'));
    const library = libraryOf([book(A, { collectionId: 'c1' })]);
    const source = atlasSource();
    const { running } = syncWithProvider(library, source);
    library.choose(A, 'c1');
    source.set(sourceOf(stand).getSnapshot());
    await vi.waitFor(() => expect(stand.books.upserts.length).toBeGreaterThan(0));
    await running.idle();
    expect([stand.books.held.get(A)?.collectionId, library.collectionOf(A)]).toEqual(['c1', 'c1']);
  });

  it('is the user\'s latest choice where the user moved it there, and taken into the importer at once', async () => {
    expect(await told('user')).toEqual(['c2']);
  });

  it('leaves a choice made in the importer where Atlas placed it itself, or does not say who moved it', async () => {
    expect([await told('atlas'), await told(undefined)]).toEqual([['c3'], ['c3']]);
  });
});
