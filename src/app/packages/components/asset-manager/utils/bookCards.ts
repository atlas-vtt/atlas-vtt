import { TFile, type App } from 'obsidian';
import type { BookStatus } from '../../../../api/apiTypes';
import { bookName, type BookAsset as StoredBook } from '../../../../books/bookTypes';
import type { BookAsset } from '../types';
import { DEFAULT_COVER, heightShare, type CoverShape } from './coverFormats';

/**
 * Addresses of covers outside the vault's file list (a provider's plugin folder), one per path and change of the
 * book: Obsidian gives such a path a new address on every call, and a new address loads the picture again.
 */
const coverAddresses = new Map<string, { modifiedAt: number; url: string }>();

/** The address a cover loads from; '' for a book without one. */
export function coverUrl(app: App, book: Pick<StoredBook, 'coverPath' | 'modifiedAt'>): string {
  const path = book.coverPath;
  if (!path) return '';
  const file = app.vault.getAbstractFileByPath(path);
  if (file instanceof TFile) return app.vault.getResourcePath(file);
  const kept = coverAddresses.get(path);
  if (kept && kept.modifiedAt === book.modifiedAt) return kept.url;
  const url = app.vault.adapter.getResourcePath(path);
  coverAddresses.set(path, { modifiedAt: book.modifiedAt, url });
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
