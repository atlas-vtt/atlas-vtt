import type { App } from 'obsidian';
import type { BookProvider } from '../api/apiTypes';
import { stillRunning, untilUnloaded, type Running } from '../api/apiRunning';
import { runInBackground } from '../utils/backgroundTask';
import { collectionIdOfPath } from '../services/assetPaths';
import { AssetService } from '../services/AssetService';
import type { PlacementContext } from './bookPlacement';
import { moveBooks, moveBooksToFolder, placeBooks, relocateBookFolder, removeBooks, renameBook, retagBooks, returnBooks, setBookTags, upsertBook } from './bookEdits';
import { bookProvider } from './bookProvider';
import { BookStore } from './BookStore';
import type { BookAsset, BookInput } from './bookTypes';

/**
 * The library's books as the user and their provider change them: each change goes through the store, and the
 * provider hears of what the user did (a book moved, deleted) and of a collection that moved under its books.
 */

/**
 * The collections books are placed against, once the asset index was first checked against the vault. Loaded alone it
 * may not hold them yet: an index rebuilt after it could not be read holds only a default collection until that check
 * has read the collections' files, and a book placed against it went there and lost its collection.
 */
async function placementOf(app: App): Promise<PlacementContext> {
  const assets = AssetService.getInstance(app);
  await assets.vaultChecked();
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

function tellMoved(moved: readonly BookAsset[], by: 'user' | 'atlas'): void {
  for (const book of moved) providerOf(book)?.collectionChanged(book.id, book.collection, by);
}

/** Its forget is not waited for: nothing the provider does, or never does, may hold up Atlas. */
function tellForgotten(forgotten: readonly BookAsset[]): void {
  for (const book of forgotten) void providerOf(book)?.forget(book.id);
}

/**
 * A provider's book taken in. Where it lands elsewhere than the collection named, or, naming none, than the one it was
 * in (gone or renamed since), the provider is answered with the one it is in.
 */
export async function takeBook(app: App, provider: BookProvider, input: BookInput, running: Running): Promise<void> {
  const context = await stillRunning(running, placementOf(app));
  const { book, asked } = await stillRunning(running, BookStore.forApp(app).edit((books) => ({
    asked: input.collectionId ?? books.get(input.id)?.collection ?? null,
    book: upsertBook(books, input, provider.id, context, Date.now()),
  })));
  if (asked !== null && book.collection !== asked) provider.collectionChanged(book.id, book.collection, 'atlas');
}

/** Moves books to another collection (the asset manager's Move to collection). */
export async function moveBooksTo(app: App, ids: readonly string[], collectionId: string): Promise<void> {
  const store = BookStore.forApp(app);
  const { collections } = await placementOf(app);
  const place = collections.find((each) => each.id === collectionId);
  if (!place) throw new Error(`Collection ${collectionId} not found`);
  tellMoved(await store.edit((books) => moveBooks(books, ids, place, Date.now())), 'user');
}

/** Moves books into a folder of their collection's Books tab (null: the tab's top level). */
export function moveBooksToFolderIn(app: App, ids: readonly string[], folder: string | null): Promise<readonly BookAsset[]> {
  return BookStore.forApp(app).edit((books) => moveBooksToFolder(books, ids, folder, Date.now()));
}

/** Updates books in `collection` after a Books tab folder was renamed or moved from `from` to `to` (null: top level). */
export async function relocateBooksInFolder(app: App, collection: string, from: string, to: string | null): Promise<void> {
  await BookStore.forApp(app).edit((books) => relocateBookFolder(books, collection, from, to, Date.now()));
}

/** A book's PDF in the vault, as deleting the book offers to trash it. */
export interface BookPdf {
  readonly path: string;
  /** In its collection's folder, where the provider copied it on import, rather than the user's own file elsewhere. */
  readonly inCollection: boolean;
}

/** The PDFs in the vault of the books, as deleting them offers to trash them; a book with no PDF in the vault has none here. */
export function vaultPdfsOf(app: App, ids: readonly string[]): BookPdf[] {
  const store = BookStore.forApp(app);
  return ids.flatMap((id) => {
    const book = store.get(id);
    const path = book?.pdfPath;
    return book && path && app.vault.getFileByPath(path) ? [{ path, inCollection: collectionIdOfPath(path) === book.collection }] : [];
  });
}

/**
 * Takes books out of the library and has their provider delete everything it kept of them; the statblocks and tokens
 * made from them stay. With `trashPdfs` their PDFs in the vault go to the trash, as the user's setting for deleted
 * files says. Atlas trashes them itself, so the provider's `forget` stays as it was and an older provider's books lose
 * their PDFs alike; it does not wait for the provider, which never touches the PDF and may never answer.
 */
export async function deleteBooks(app: App, ids: readonly string[], trashPdfs: boolean): Promise<void> {
  const deleted = await BookStore.forApp(app).edit((books) => removeBooks(books, ids));
  tellForgotten(deleted);
  if (!trashPdfs) return;
  await Promise.all(deleted.map(async ({ pdfPath }) => {
    const file = pdfPath ? app.vault.getFileByPath(pdfPath) : null;
    if (file) await app.fileManager.trashFile(file).catch((error: unknown) => console.error(`[Atlas] Could not trash the PDF ${file.path}`, error));
  }));
}

/**
 * Deletes collections (`deleteCollections`) with the registered provider's books in them (`booksIn`), in this order:
 * the books leave the library, so nothing places them in the default collection once their collection is gone; the
 * collections go; then the books whose collection went stay out, also where their provider handed one in again
 * meanwhile, and the provider forgets each book the library no longer holds; those whose collection stayed (the delete
 * failed) come back as they were. A books file Atlas cannot reach never holds up the delete: its books stay, and are
 * placed in the default collection later, as when no provider is registered.
 */
export async function deleteCollectionsWithBooks(app: App, collectionIds: readonly string[], deleteCollections: () => Promise<void>): Promise<void> {
  const provider = bookProvider.get();
  if (!provider) return deleteCollections();
  const store = BookStore.forApp(app);
  const taken = await store.edit((books) => removeBooks(books, booksIn(books.values(), collectionIds, provider).map((book) => book.id))).catch((error: unknown) => {
    console.error('[Atlas] The books of the deleted collections could not leave the library', error);
    return [];
  });
  try {
    await deleteCollections();
  } finally {
    const held = new Set(AssetService.getInstance(app).loadedCollections().map((collection) => collection.id));
    const went = taken.filter((book) => !held.has(book.collection));
    const stayed = taken.filter((book) => held.has(book.collection));
    if (taken.length > 0) {
      await store.edit((books) => {
        removeBooks(books, went.map((book) => book.id));
        returnBooks(books, stayed);
      }).catch((error: unknown) => console.error('[Atlas] The books of the deleted collections could not be settled', error));
    }
    tellForgotten(went.filter((book) => !store.get(book.id)));
  }
}

/**
 * The books of `provider` in the collections. Another provider's books stay in the library: the user cannot see them
 * while it is away, and it could not be told they were forgotten.
 */
function booksIn(books: Iterable<BookAsset>, collectionIds: readonly string[], provider: BookProvider): BookAsset[] {
  return [...books].filter((book) => book.provider === provider.id && collectionIds.includes(book.collection));
}

/**
 * What deleting collections does to their books (`deleteCollectionsWithBooks`): how many leave the library, and where
 * their PDFs in the vault go. A PDF in the folder of a collection deleted goes to the trash with that folder; every
 * other stays. A book with no PDF in the vault (dropped from outside it, or its PDF gone since) counts for neither.
 */
export interface BooksGoing {
  readonly count: number;
  readonly pdfsKept: number;
  readonly pdfsTrashed: number;
}

const NO_BOOKS_GOING: BooksGoing = { count: 0, pdfsKept: 0, pdfsTrashed: 0 };

/**
 * What deleting `collectionIds` does to the books in them: nothing while no provider is registered, nor where the books
 * file cannot be read, as then the delete leaves them where they are.
 */
export async function booksGoingWith(app: App, collectionIds: readonly string[]): Promise<BooksGoing> {
  const provider = bookProvider.get();
  if (!provider) return NO_BOOKS_GOING;
  const store = BookStore.forApp(app);
  if (!(await store.load().then(() => true, () => false))) return NO_BOOKS_GOING;
  const going = booksIn(store.getSnapshot(), collectionIds, provider);
  const pdfs = going.flatMap(({ pdfPath }) => (pdfPath && app.vault.getFileByPath(pdfPath) ? [pdfPath] : []));
  const pdfsTrashed = pdfs.filter((path) => collectionIds.includes(collectionIdOfPath(path) ?? '')).length;
  return { count: going.length, pdfsKept: pdfs.length - pdfsTrashed, pdfsTrashed };
}

/**
 * Places every book in its collection as the library has it now, after collections were renamed or went. The API
 * passes its `running`; the asset manager's own call ends with its view, which Atlas's unload takes down first, and
 * its store, released by that unload, writes nothing after it.
 */
export async function followCollections(app: App, running: Running = () => true): Promise<void> {
  const store = BookStore.forApp(app);
  const context = await stillRunning(running, placementOf(app));
  tellMoved(await stillRunning(running, store.edit((books) => placeBooks(books, context, Date.now()))), 'atlas');
}

/** `followCollections` in the background, settled quietly where Atlas unloads meanwhile. */
export function followCollectionsLater(app: App, running?: Running): void {
  runInBackground(untilUnloaded(followCollections(app, running)), 'Placing books in their collections');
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
