import { TFile, TFolder, type App } from 'obsidian';
import type { BookProvider, BookStatus, PendingBook } from '../../../../api/apiTypes';
import { bookProvider } from '../../../../books/bookProvider';
import { bookName, type BookAsset as StoredBook } from '../../../../books/bookTypes';
import type { AnyAsset, BookAsset } from '../types';
import { folderIdOf, tabFolderPath } from './assetFolders';
import { DEFAULT_COVER, coverShape, heightShare, type CoverShape } from './coverFormats';

/**
 * Addresses of covers outside the vault's file list (a provider's plugin folder), one per path while their provider is
 * registered: Obsidian gives such a path a new address on every call, and a new address loads the picture again, which
 * a book's modified date moving while it is read did every few seconds. A cover drawn anew at the same path shows once
 * its provider registers again (its plugin reloaded), and the addresses go with the provider that leaves.
 */
const coverAddresses = new WeakMap<BookProvider, Map<string, string>>();

function addressesOf(provider: BookProvider): Map<string, string> {
  let addresses = coverAddresses.get(provider);
  if (!addresses) {
    addresses = new Map();
    coverAddresses.set(provider, addresses);
  }
  return addresses;
}

/** The address a cover loads from; '' for a book without one. */
export function coverUrl(app: App, book: Pick<StoredBook, 'coverPath'>): string {
  const path = book.coverPath;
  if (!path) return '';
  const file = app.vault.getAbstractFileByPath(path);
  if (file instanceof TFile) return app.vault.getResourcePath(file);
  const provider = bookProvider.get();
  if (!provider) return app.vault.adapter.getResourcePath(path);
  const addresses = addressesOf(provider);
  const url = addresses.get(path) ?? app.vault.adapter.getResourcePath(path);
  addresses.set(path, url);
  return url;
}

/** How a book's card stands in the grid: its cover's shape, and the tallest cover's height beside it (`BookAsset`). */
export interface BookPlace {
  cover: CoverShape;
  shelf: number;
}

const UNREAD: BookPlace = { cover: DEFAULT_COVER, shelf: heightShare(DEFAULT_COVER) };

/** Folder id for a book's saved folder when that vault folder still exists, else null (shown at top level). */
function bookFolderId(app: App, book: Pick<StoredBook, 'collection' | 'folder'>): string | null {
  if (!book.folder) return null;
  const path = `${tabFolderPath(book.collection, 'books')}/${book.folder}`;
  return app.vault.getAbstractFileByPath(path) instanceof TFolder ? folderIdOf(path) : null;
}

/** A stored book as the asset manager shows it, with what its provider says of it now. */
export function bookCard(app: App, book: StoredBook, status: BookStatus | null, place: BookPlace = UNREAD): BookAsset {
  return {
    id: book.id,
    name: bookName(book),
    type: 'books',
    thumbnailUrl: coverUrl(app, book),
    tags: [...book.tags],
    folderId: bookFolderId(app, book),
    modifiedAt: book.modifiedAt,
    status,
    cover: place.cover,
    shelf: place.shelf,
  };
}

/** The books listed on the shelf of the tallest cover listed, not the collection's: else a search's shorter covers stand under empty room. */
export function onListedShelf(assets: AnyAsset[]): AnyAsset[] {
  const shelf = assets.reduce((tallest, asset) => (asset.type === 'books' ? Math.max(tallest, heightShare(asset.cover)) : tallest), 0);
  return assets.map((asset) => (asset.type === 'books' && asset.shelf !== shelf ? { ...asset, shelf } : asset));
}

/** The shape a cover of `aspect` (its width over its height) is shown in; null where it is not given. */
export function aspectShape(aspect: number | null | undefined): CoverShape | null {
  return aspect ? coverShape(aspect, 1) : null;
}

/**
 * Whether `book` is taken for the book of an add that has not named it yet. A provider may hand a book in a moment
 * before its add names it, and the book would stand beside its own add meanwhile: a book of an add's collection handed
 * in since Atlas first saw that add under way waits until the add names its book or ends. `unnamedSince` holds, per add
 * key, when Atlas first saw it under way without a book.
 */
export function awaitsItsAdd(book: Pick<StoredBook, 'collection' | 'createdAt'>, adds: readonly PendingBook[], unnamedSince: ReadonlyMap<string, number>): boolean {
  return adds.some((add) => !add.bookId && add.collectionId === book.collection && book.createdAt > (unnamedSince.get(add.key) ?? Infinity));
}

const ADDING = 'adding:';

/** The id, and the cell key, of the card of a book its provider is adding. */
export function addingCardId(key: string): string {
  return `${ADDING}${key}`;
}

/** A card of a book being added: no book of the library, so it is never selected, opened or acted on. */
export function isAddingCard(asset: AnyAsset): boolean {
  return asset.type === 'books' && asset.adding !== undefined;
}

/** Whether `id` names the card of a book being added. */
export function isAddingCardId(id: string): boolean {
  return id.startsWith(ADDING);
}

/**
 * A book its provider is adding (`PendingBook`), as a card with no cover. It counts as newer than every book, the
 * later listed the newer, so the book that arrives as the newest of the library lands where its card stood in either
 * order: after the adds still waiting, newest first, and before them, oldest first.
 */
export function addingCard(pending: PendingBook, index: number, count: number, place: BookPlace = UNREAD): BookAsset {
  const id = addingCardId(pending.key);
  return {
    id,
    name: pending.name,
    type: 'books',
    thumbnailUrl: '',
    tags: [],
    folderId: null,
    modifiedAt: Number.MAX_SAFE_INTEGER - (count - index),
    status: null,
    cover: place.cover,
    shelf: place.shelf,
    adding: { progress: pending.progress },
  };
}
