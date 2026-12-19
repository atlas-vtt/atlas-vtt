import type { BookSession } from '../book/BookSession';
import type { BookSessions } from '../book/BookSessions';
import type { Ticket } from '../book/BookLives';
import type { BookLibrary } from './BookLibrary';
import type { LibraryBook } from './libraryModel';

export interface AddedBook {
  /** The book was in the library before, in another collection or in none named: the user is told it moved. */
  readonly moved: { readonly title: string } | null;
}

export interface AddedJob {
  /** The job the added PDF opened as. */
  readonly job: Pick<BookSession, 'sessionId' | 'sha256'>;
  /** The library's books before the add began. */
  readonly before: readonly LibraryBook[];
  readonly collectionId: string;
  /** The add's ticket: a forget asked for since drops the placing. */
  readonly ticket: Ticket;
}

/**
 * A PDF the user added to `collectionId`, opened as its book's job, is put there in the book's life. The add is what
 * the user asked for, so a book the library held already moves into that collection; only opening a book never moves
 * it. `null` where the book was forgotten since the add began.
 */
export function placeAdded(library: Pick<BookLibrary, 'getSnapshot' | 'choose'>, sessions: Pick<BookSessions, 'get' | 'lives'>, { job, before, collectionId, ticket }: AddedJob): Promise<AddedBook | null> {
  return sessions.lives.run(job.sha256, ticket, async (hold): Promise<AddedBook | null> => {
    if (sessions.get(job.sessionId) !== job) return null;
    const held = before.find((book) => book.sha256 === job.sha256);
    const now = library.getSnapshot().books.find((book) => book.sha256 === job.sha256);
    await hold(library.choose(job.sha256, collectionId));
    return { moved: held && now?.collectionId !== collectionId ? { title: held.title } : null };
  }, () => null);
}
