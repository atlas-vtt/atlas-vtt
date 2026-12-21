import type { BookSessions } from '../book/BookSessions';
import { isMarked } from '../read/readerFiles';
import type { BookStore } from '../store/bookStore';
import type { Covers } from './covers';

/**
 * Startup housekeeping for the library: drops glanced-at external PDFs that hold no user work, and prunes orphan
 * cover files whose books no longer exist.
 */

export interface CleanupDeps {
  readonly books: BookStore;
  readonly covers: Covers;
  readonly sessions: BookSessions;
}

/**
 * Books opened from outside the vault in an earlier session, never read for anything and never marked: the vault never
 * held their PDF and none was added on purpose, so no book of them is kept. One read, worked on in a draft, or with a
 * bookmark or highlight stays, shown missing until its PDF is found.
 */
export async function dropUnkeptBooks({ books, sessions }: Pick<CleanupDeps, 'books' | 'sessions'>): Promise<void> {
  const glanced = [...books.getSnapshot().values()].filter((entry) => entry.pdf.vaultPath === null && entry.progress.kind === 'unread' && !sessions.forBook(entry.pdf.sha256));
  if (glanced.length === 0) return;
  await Promise.all(glanced.map(async ({ pdf: { sha256 } }) => {
    if (!(await isMarked(books, sha256))) await books.forget(sha256);
  }));
}

/** Covers no book holds any more (a book forgotten elsewhere), each removed in its book's life. */
export async function pruneOrphanCovers({ books, covers, sessions }: CleanupDeps): Promise<void> {
  const orphans = [...covers.getSnapshot()].filter((sha256) => !books.entry(sha256) && !sessions.forBook(sha256));
  if (orphans.length === 0) return;
  await Promise.all(orphans.map((sha256) => sessions.lives.run(sha256, sessions.lives.ticket(), async (hold) => {
    if (books.entry(sha256) || sessions.forBook(sha256)) return;
    await hold(covers.remove(sha256).catch(() => undefined));
  }, () => undefined)));
}
