import { ItemView, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { viewKey } from './bookViews';

/**
 * The view of a book in a window of its own, as Obsidian keeps it in its layout and restores it at start. Named by the
 * plugin's former id (`formerPlugin.ts`) and kept, so the windows saved under it come back after the move to Atlas Books.
 */
export const BOOK_WINDOW_VIEW = 'atlas-statblock-importer-book';

/** What a book's window asks of the books' windows (`BookWindows`). */
export interface BookWindowHost {
  /** Shows the view `key` of a book (`bookViews.ts`) in `view`, once the library knows whether the book is there. */
  show(view: BookWindowView, key: string): void;
  /** `view` goes, with its window. */
  gone(view: BookWindowView): void;
  titleOf(key: string): string;
}

/** The book's hash a view's kept state names; `null` for any other state. */
export function bookOfState(state: unknown): string | null {
  const sha256: unknown = state && typeof state === 'object' ? Reflect.get(state, 'sha256') : null;
  return typeof sha256 === 'string' && /^[0-9a-f]{64}$/.test(sha256) ? sha256 : null;
}

/**
 * A book in a window of its own: the view only names the book, which Obsidian keeps with the window in its layout; the
 * books' windows show the book's page in it, as a panel shows it over the Atlas view.
 */
export class BookWindowView extends ItemView {
  sha256: string | null = null;
  /** Which view of the book the window shows: 1 for the book's own. */
  number = 1;

  /** The key of the book's view the window shows; `null` until it names a book. */
  get key(): string | null {
    return this.sha256 ? viewKey(this.sha256, this.number) : null;
  }

  constructor(leaf: WorkspaceLeaf, private readonly windows: BookWindowHost) {
    super(leaf);
  }

  getViewType(): string {
    return BOOK_WINDOW_VIEW;
  }

  getDisplayText(): string {
    return this.key ? this.windows.titleOf(this.key) : '';
  }

  getIcon(): string {
    return 'book-open';
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), sha256: this.sha256, ...(this.number > 1 && { view: this.number }) };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const sha256 = bookOfState(state);
    const view: unknown = state && typeof state === 'object' ? Reflect.get(state, 'view') : null;
    const number = typeof view === 'number' && Number.isInteger(view) && view > 1 ? view : 1;
    if (sha256 && (sha256 !== this.sha256 || number !== this.number)) {
      this.sha256 = sha256;
      this.number = number;
      this.windows.show(this, viewKey(sha256, number));
    }
    await super.setState(state, result);
  }

  protected override async onClose(): Promise<void> {
    this.windows.gone(this);
  }
}
