import type { BookSession } from '../../book/BookSession';
import type { PageLayout } from '../../read/spreads';

/** The choices of a view of a book: one page or two, and Zen mode. */
export interface Choices {
  readonly layout: PageLayout;
  readonly zen: boolean;
}

/**
 * The choices of one view of a book, and whether it is the book's view: the book's view keeps its choices and its place
 * in the book's reader record, which the next session opens on; a further view keeps its own while it is shown, starting
 * from the book's. A further view that becomes the book's view (the book's own closed) writes its choices to the record.
 */
export class ViewChoices {
  private own: Choices;
  private kept: Choices | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly job: Pick<BookSession, 'reader'>, private primary: boolean) {
    this.own = ViewChoices.ofBook(job);
  }

  private static ofBook(job: Pick<BookSession, 'reader'>): Choices {
    const record = job.reader.store.getState();
    return { layout: record.layout ?? 'spread', zen: record.zen ?? false };
  }

  /** Whether this view is the book's: the one whose place and choices the book keeps. */
  get keepsBook(): boolean {
    return this.primary;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    const off = this.job.reader.store.subscribe(() => {
      if (this.primary) listener();
    });
    return () => {
      this.listeners.delete(listener);
      off();
    };
  };

  readonly getSnapshot = (): Choices => {
    if (!this.primary) return this.own;
    const book = ViewChoices.ofBook(this.job);
    if (this.kept?.layout !== book.layout || this.kept.zen !== book.zen) this.kept = book;
    return this.kept;
  };

  setLayout(layout: PageLayout): void {
    if (this.primary) this.job.reader.edit({ type: 'layout', layout });
    else this.change({ ...this.own, layout });
  }

  setZen(zen: boolean): void {
    if (this.primary) this.job.reader.edit({ type: 'zen', zen });
    else this.change({ ...this.own, zen });
  }

  /** This view becomes the book's: its choices are the book's from now on. */
  promote(): void {
    if (this.primary) return;
    this.primary = true;
    this.job.reader.edit({ type: 'layout', layout: this.own.layout });
    this.job.reader.edit({ type: 'zen', zen: this.own.zen });
    this.tell();
  }

  private change(choices: Choices): void {
    this.own = choices;
    this.tell();
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }
}
