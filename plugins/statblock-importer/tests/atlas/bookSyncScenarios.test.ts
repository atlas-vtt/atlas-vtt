import { describe, expect, it } from 'vitest';
import { booksOf } from '../../src/atlas/atlasBooks';
import { tokenLibraryOf } from '../../src/atlas/atlasLibrary';
import { PROVIDER_ID } from '../../src/atlas/bookProvider';
import { atlasWith } from '../scanJob/scanFixtures';
import { atlasSource } from '../scanJob/scanJobFixtures';
import { atlasStandIn, type AtlasStandIn, type BookSummary } from '../support/atlasApi';
import { GENERIC_ROLES } from '../support/atlasStandInLibrary';
import { A, book, libraryOf, syncWithProvider } from './bookSyncSupport';

// Orders of events the generated sync tests do not reach, each where the user's latest place for a book must stand.

type Books = AtlasStandIn['api']['books'];

const held = (id: string, collectionId: string): BookSummary => ({ id, name: 'Held', collectionId, tags: [], coverPath: null, pdfPath: null, provider: PROVIDER_ID });

const sourceOf = (stand: AtlasStandIn, books: Books = stand.api.books): ReturnType<typeof atlasSource> => atlasSource(atlasWith({ books: booksOf({ books } as never), tokens: tokenLibraryOf(stand.api as never) }));

/** One of Atlas's calls, held until the test lets it go on. */
function gate(): { wait: () => Promise<void>; asked: () => boolean; open: () => void } {
  let asked = false;
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return { wait: () => { asked = true; return opened; }, asked: () => asked, open };
}

const turns = async (count = 20): Promise<void> => {
  for (let turn = 0; turn < count; turn++) await new Promise((resolve) => { setTimeout(resolve, 0); });
};

describe('the user\'s latest place for a book', () => {
  it('is a move to the default collection on the Books tab while a hand-in naming another collection is under way', async () => {
    const stand = atlasStandIn();
    stand.library.add({ id: 'c2', name: 'Crypt', systemId: null, statblockRoles: GENERIC_ROLES });
    stand.books.held.set(A, held(A, 'c2'));
    const library = libraryOf([book(A, { collectionId: 'c2' })]);
    const upserting = gate();
    const upsert: Books['upsert'] = async (entry) => {
      if (entry.collectionId === 'c3') await upserting.wait();
      return stand.api.books.upsert(entry);
    };
    const { running } = syncWithProvider(library, sourceOf(stand, { ...stand.api.books, upsert }));
    await running.idle();
    // The user picks Witchwood in the importer; while that goes to Atlas, they move the book to Monsters on the Books tab.
    library.set([book(A, { collectionId: 'c3' })]);
    await turns();
    expect(upserting.asked()).toBe(true);
    await stand.books.move(A, 'c1');
    upserting.open();
    await turns();
    await running.idle();
    expect([stand.books.held.get(A)?.collectionId, library.collectionOf(A)]).toEqual(['c1', 'c1']);
  });

  it('is a drop of the book into the collection its entry names already, before the sync took Atlas\'s place for it', async () => {
    const stand = atlasStandIn();
    // Atlas holds the book in Monsters from an earlier session; the importer's entry names Witchwood.
    stand.books.held.set(A, held(A, 'c1'));
    const library = libraryOf([book(A, { collectionId: 'c3' })]);
    const listing = gate();
    const list: Books['list'] = async () => {
      await listing.wait();
      return stand.api.books.list();
    };
    const { running } = syncWithProvider(library, sourceOf(stand, { ...stand.api.books, list }));
    await turns();
    expect(listing.asked()).toBe(true);
    // The user drops the book's PDF on Witchwood on the Books tab: the importer adds it there, as its entry says.
    library.choose(A, 'c3');
    listing.open();
    await turns();
    await running.idle();
    expect([stand.books.held.get(A)?.collectionId, library.collectionOf(A)]).toEqual(['c3', 'c3']);
  });
});

describe('Atlas\'s list of its books', () => {
  it('is asked for again where Atlas reports a book it placed while its list was under way, and the importer takes that place', async () => {
    const stand = atlasStandIn();
    stand.library.add({ id: 'c2', name: 'Crypt', systemId: null, statblockRoles: GENERIC_ROLES });
    stand.books.held.set(A, held(A, 'c2'));
    const library = libraryOf([book(A, { collectionId: 'c2' })]);
    const listing = gate();
    let answersAtOnce = true;
    const list: Books['list'] = async () => {
      const made = await stand.api.books.list();
      if (!answersAtOnce) await listing.wait();
      return made;
    };
    const { running } = syncWithProvider(library, sourceOf(stand, { ...stand.api.books, list }));
    await turns();
    await running.idle();
    // A reading's progress changes: Atlas's list is asked for again, made at once and answered once the test lets it.
    answersAtOnce = false;
    library.set([book(A, { collectionId: 'c2', stage: { kind: 'read', found: 13 } })]);
    await turns();
    expect(listing.asked()).toBe(true);
    // The user renames Crypt's folder to Tombs and makes a new Crypt: Atlas moves the book along to Tombs, and says so.
    const renaming = stand.books.renameCollection('c2', 'Tombs');
    const newCrypt = { id: 'c2', uid: 'new-crypt', name: 'Crypt', systemId: null, statblockRoles: GENERIC_ROLES };
    stand.library.add(newCrypt);
    await renaming;
    answersAtOnce = true;
    listing.open();
    await turns();
    await running.idle();
    expect([stand.books.held.get(A)?.collectionId, library.collectionOf(A)]).toEqual(['Tombs', 'Tombs']);
  });

  it('is asked for again when the importer\'s library changes, so a place Atlas gave a book that the importer did not hear is taken', async () => {
    const stand = atlasStandIn();
    stand.library.add({ id: 'c2', name: 'Crypt', systemId: null, statblockRoles: GENERIC_ROLES });
    stand.books.held.set(A, held(A, 'c1'));
    const library = libraryOf([book(A, { collectionId: 'c1' })]);
    const { running } = syncWithProvider(library, sourceOf(stand));
    await turns();
    await running.idle();
    // Atlas holds the book in Crypt now, as its books file came from another device; no provider was told.
    stand.books.held.set(A, held(A, 'c2'));
    library.set([book(A, { collectionId: 'c1', stage: { kind: 'read', found: 13 } })]);
    await turns();
    await running.idle();
    expect([stand.books.held.get(A)?.collectionId, library.collectionOf(A)]).toEqual(['c2', 'c2']);
  });
});
