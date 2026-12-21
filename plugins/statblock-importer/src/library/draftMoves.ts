import type { BookDraft } from '../scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../scanJob/book/draftReducer';
import type { BookSessions } from '../book/BookSessions';
import type { BookStore } from '../store/bookStore';
import { workOf } from '../book/bookWork';

/**
 * A file or folder moved in the vault, followed by every book whose draft records something under it: a book a job
 * holds through its job, any other in its draft file. The drafts of books no job holds are read once the first file
 * moves, so each move is checked against them without reading them again, and moves are followed one after the other:
 * one checked before the one before it was written would miss what that changed.
 */
export class DraftMoves {
  private drafts: Promise<Map<string, BookDraft>> | null = null;
  private moving: Promise<void> = Promise.resolve();
  /** The importer unloads: no move is taken from then on. */
  private disposed = false;

  constructor(private readonly books: Pick<BookStore, 'load' | 'getSnapshot' | 'drafts'>, private readonly sessions: Pick<BookSessions, 'all' | 'forBook'>, private readonly forgetting: (sha256: string) => boolean) {}

  moved(from: string, to: string): Promise<void> {
    if (this.disposed) return this.moving;
    const action: DraftAction = { type: 'moved', from, to };
    for (const job of this.sessions.all()) workOf(job)?.book.edit(action);
    this.moving = this.moving.then(() => this.moveStored(action)).catch((error: unknown) => console.error('[Atlas Books] A move could not be written to every book', error));
    return this.moving;
  }

  /** The job of the book ended: its draft as it wrote it last is the one moves are checked against. */
  ended(sha256: string): void {
    void this.drafts?.then(async (drafts) => {
      const draft = await this.books.drafts.read(sha256);
      if (draft && !this.forgetting(sha256)) drafts.set(sha256, draft);
    });
  }

  forgotten(sha256: string): void {
    void this.drafts?.then((drafts) => drafts.delete(sha256));
  }

  /** No move is taken from now on; resolves once the moves taken are written to every draft. */
  dispose(): Promise<void> {
    this.disposed = true;
    return this.moving;
  }

  private async moveStored(action: DraftAction): Promise<void> {
    const drafts = await (this.drafts ??= this.readDrafts());
    const affected: string[] = [];
    for (const [sha256, draft] of drafts) {
      if (this.sessions.forBook(sha256) || this.forgetting(sha256) || draftReducer(draft, action) === draft) continue;
      affected.push(sha256);
    }
    if (affected.length === 0) return;
    await Promise.all(affected.map(async (sha256) => {
      const next = await this.books.drafts.update(sha256, (current) => draftReducer(current, action));
      if (next) drafts.set(sha256, next);
      else drafts.delete(sha256);
    }));
  }

  private async readDrafts(): Promise<Map<string, BookDraft>> {
    await this.books.load();
    const books = [...this.books.getSnapshot().values()].filter((entry) => entry.progress.kind === 'draft');
    const drafts = await Promise.all(books.map((entry) => this.books.drafts.read(entry.pdf.sha256)));
    return new Map(drafts.flatMap((draft) => (draft ? [[draft.pdf.sha256, draft] as const] : [])));
  }
}
