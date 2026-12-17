import type { App } from 'obsidian';
import type { BookProvider } from '../api/apiTypes';
import { AssetService } from '../services/AssetService';
import type { PlacementContext } from './bookPlacement';
import { moveBooks, placeBooks, removeBooks, renameBook, retagBooks, setBookTags, upsertBook } from './bookEdits';
import { bookProvider, providerCalls } from './bookProvider';
import { BookStore } from './BookStore';
import type { BookAsset, BookInput } from './bookTypes';

/**
 * The library's books as the user and their provider change them: each change goes through the store, and the
 * provider hears of what the user did (a book moved, forgotten) and of a collection that moved under its books.
 */

/** The collections books are placed against, once the asset index is loaded. */
async function placementOf(app: App): Promise<PlacementContext> {
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  return {
    collections: assets.loadedCollections().map(({ id, uid }) => ({ id, uid: uid || null })),
    defaultId: assets.getDefaultCollectionId(),
  };
}

/** The provider registered now, where `book` is one of its books. */
function providerOf(book: BookAsset): BookProvider | null {
  const provider = bookProvider.get();
  return provider && provider.id === book.provider ? provider : null;
}

function tellMoved(moved: readonly BookAsset[]): void {
  for (const book of moved) {
    const provider = providerOf(book);
    if (provider) providerCalls.collectionChanged(provider, book.id, book.collection);
  }
}

/** A provider's book taken in; a collection named that the library does not hold is answered with the one the book is in. */
export async function takeBook(app: App, provider: BookProvider, input: BookInput): Promise<void> {
  const context = await placementOf(app);
  const book = await BookStore.forApp(app).edit((books) => upsertBook(books, input, provider.id, context, Date.now()));
  if (input.collectionId !== null && book.collection !== input.collectionId) providerCalls.collectionChanged(provider, book.id, book.collection);
}

/** Moves books to another collection (the asset manager's Move to collection). */
export async function moveBooksTo(app: App, ids: readonly string[], collectionId: string): Promise<void> {
  const { collections } = await placementOf(app);
  const place = collections.find((each) => each.id === collectionId);
  if (!place) throw new Error(`Collection ${collectionId} not found`);
  tellMoved(await BookStore.forApp(app).edit((books) => moveBooks(books, ids, place, Date.now())));
}

/** Takes books out of the library and has their provider forget them; their PDFs, notes and tokens stay. */
export async function forgetBooks(app: App, ids: readonly string[]): Promise<void> {
  const removed = await BookStore.forApp(app).edit((books) => removeBooks(books, ids));
  await forgetWithProvider(removed);
}

/**
 * The books in the collections named, read before they are deleted: once a collection is gone, its books are placed in
 * the default collection (`followCollections`), so its delete forgets them by these ids.
 */
export async function bookIdsIn(app: App, collectionIds: readonly string[]): Promise<string[]> {
  const store = BookStore.forApp(app);
  await store.load();
  return store.getSnapshot().filter((book) => collectionIds.includes(book.collection)).map((book) => book.id);
}

async function forgetWithProvider(books: readonly BookAsset[]): Promise<void> {
  for (const book of books) {
    const provider = providerOf(book);
    if (provider) await providerCalls.forget(provider, book.id);
  }
}

/** Places every book in its collection as the library has it now, after collections were renamed or went. */
export async function followCollections(app: App): Promise<void> {
  const context = await placementOf(app);
  tellMoved(await BookStore.forApp(app).edit((books) => placeBooks(books, context, Date.now())));
}

/** Gives a book the user's own name; an empty one shows the provider's name again (`renameBook`). */
export async function renameBookTo(app: App, id: string, name: string): Promise<void> {
  await BookStore.forApp(app).edit((books) => renameBook(books, id, name, Date.now()));
}

export function setTagsOfBooks(app: App, changes: readonly { id: string; tags: readonly string[] }[]): Promise<void> {
  return BookStore.forApp(app).edit((books) => setBookTags(books, changes, Date.now()));
}

/** A tag of the collection was renamed or deleted: its books' tags follow. */
export function retagCollectionBooks(app: App, collection: string, retag: (tags: readonly string[]) => readonly string[]): Promise<void> {
  return BookStore.forApp(app).edit((books) => retagBooks(books, collection, retag, Date.now()));
}
