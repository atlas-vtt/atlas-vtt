import type { BookWork } from '../book/bookWork';
import type { BookDraft } from '../scanJob/book/bookDraft';
import type { BookStore } from '../store/bookStore';

/**
 * A book is in one collection, its entry's, and its Draft imports into it. A Draft that takes another one (the user
 * chose it for an import) moves the book there; a Draft looked at anew that names none, or one from before the book
 * moved, takes the book's.
 */

type Entries = Pick<BookStore, 'entry' | 'place' | 'load' | 'worked'>;

/** Brings the Draft and the book into one collection; `before` is the Draft before it changed, `null` for one looked at anew. */
export function alignCollection(books: Entries, sha256: string, work: BookWork, before: BookDraft | null): void {
  const { draft } = work.store.getState();
  const entry = books.entry(sha256);
  if (!draft || !entry || draft.collectionId === entry.collectionId) return;
  if (before) {
    if (draft.collectionId !== before.collectionId && draft.collectionId !== null) void books.place(sha256, draft.collectionId);
  } else if (entry.collectionId !== null) work.book.edit({ type: 'chooseCollection', collectionId: entry.collectionId });
}

/** Follows the Draft as it changes: the book counts as worked on, and the two stay in one collection. The function handed back stops it. */
export function followDraft(books: Entries, sha256: string, work: BookWork): () => void {
  void books.load().then(() => alignCollection(books, sha256, work, null));
  return work.store.subscribe((state, before) => {
    if (state.draft === before.draft) return;
    void books.worked(sha256);
    alignCollection(books, sha256, work, before.draft);
  });
}
