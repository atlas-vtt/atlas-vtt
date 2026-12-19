import { ItemView, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';

/** The view of a book in a window of its own, as Obsidian keeps it in its layout and restores it at start. */
export const BOOK_WINDOW_VIEW = 'atlas-statblock-importer-book';

/** What a book's window asks of the books' windows (`BookWindows`). */
export interface BookWindowHost {
  /** Shows the book `sha256` in `view`, once the library knows whether it is there. */
  show(view: BookWindowView, sha256: string): void;
  /** `view` goes, with its window. */
  gone(view: BookWindowView): void;
  titleOf(sha256: string): string;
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

  constructor(leaf: WorkspaceLeaf, private readonly windows: BookWindowHost) {
    super(leaf);
  }

  getViewType(): string {
    return BOOK_WINDOW_VIEW;
  }

  getDisplayText(): string {
    return this.sha256 ? this.windows.titleOf(this.sha256) : '';
  }

  getIcon(): string {
    return 'book-open';
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), sha256: this.sha256 };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const sha256 = bookOfState(state);
    if (sha256 && sha256 !== this.sha256) {
      this.sha256 = sha256;
      this.windows.show(this, sha256);
    }
    await super.setState(state, result);
  }

  protected override async onClose(): Promise<void> {
    this.windows.gone(this);
  }
}
