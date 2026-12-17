import { TFile, type App } from 'obsidian';
import type { BookProvider, BookStatus } from '../../../../api/apiTypes';
import { bookProvider } from '../../../../books/bookProvider';
import { bookName, type BookAsset as StoredBook } from '../../../../books/bookTypes';
import type { BookAsset } from '../types';
import { DEFAULT_COVER, heightShare, type CoverShape } from './coverFormats';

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

/** A stored book as the asset manager shows it, with what its provider says of it now. */
export function bookCard(app: App, book: StoredBook, status: BookStatus | null, place: BookPlace = UNREAD): BookAsset {
  return {
    id: book.id,
    name: bookName(book),
    type: 'books',
    thumbnailUrl: coverUrl(app, book),
    tags: [...book.tags],
    folderId: null,
    modifiedAt: book.modifiedAt,
    status,
    cover: place.cover,
    shelf: place.shelf,
  };
}
