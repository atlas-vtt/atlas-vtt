import type { AtlasBookBookmark } from '../atlas/atlasBooks';
import type { BookSessions } from '../book/BookSessions';
import type { BookLibrary } from '../library/BookLibrary';
import type { ReaderRecord } from '../read/readerTypes';
import type { BookStore } from '../store/bookStore';

/** What `readBookBookmarks` needs to list every library book's bookmarks without opening any PDF. */
export interface BookBookmarksSource {
  readonly library: Pick<BookLibrary, 'getSnapshot' | 'load'>;
  readonly sessions: Pick<BookSessions, 'forBook'>;
  readonly files: Pick<BookStore, 'readers'>;
}

function bookmarksOfRecord(bookId: string, record: Pick<ReaderRecord, 'bookmarks' | 'bookmarkNames'>): AtlasBookBookmark[] {
  const pages = [...new Set(record.bookmarks.filter((page) => Number.isInteger(page) && page >= 0))].sort((a, b) => a - b);
  return pages.map((pageIndex) => {
    const raw = record.bookmarkNames[pageIndex];
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return { bookId, page: pageIndex + 1, name: trimmed || '' };
  });
}

/**
 * Every bookmark across the library's books: read from the live open session when open,
 * otherwise from the persisted reader record without opening any PDF. Sorted by book then page.
 */
export async function readBookBookmarks({ library, sessions, files }: BookBookmarksSource): Promise<readonly AtlasBookBookmark[]> {
  if (!library.getSnapshot().loaded) await library.load();
  const books = [...library.getSnapshot().books].sort((a, b) => (a.sha256 < b.sha256 ? -1 : a.sha256 > b.sha256 ? 1 : 0));
  const perBook = await Promise.all(books.map(async ({ sha256 }) => {
    const live = sessions.forBook(sha256)?.reader.store.getState();
    const record = live ?? await files.readers.read(sha256);
    return record ? bookmarksOfRecord(sha256, record) : [];
  }));
  return perBook.flat();
}
