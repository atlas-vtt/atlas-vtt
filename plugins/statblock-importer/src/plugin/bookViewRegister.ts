import { freeView, viewKey, viewOf } from './bookViews';

/**
 * One view's part among a book's views: whether it is the book's view, the one whose place, layout and Zen choice the
 * book keeps between sessions (`viewChoices.ts`). A further view becomes the book's once the book's own closes.
 */
export class ViewRole {
  private readonly listeners = new Set<() => void>();

  constructor(readonly key: string, readonly number: number, private primary: boolean) {}

  get keepsBook(): boolean {
    return this.primary;
  }

  /** Calls `listener` once this view becomes the book's. */
  onPromote(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  promote(): void {
    if (this.primary) return;
    this.primary = true;
    for (const listener of [...this.listeners]) listener();
  }
}

/**
 * The views of each book shown now, by their keys (`bookViews.ts`): which is the book's, which was used last (where the
 * Books tab's card and a link from a note go), and the number a new one takes. Nothing of it is stored: a further view
 * is the session's alone.
 */
export class BookViewsRegister {
  private readonly roles = new Map<string, ViewRole>();
  private readonly last = new Map<string, string>();

  /** The view `key` is shown: the book's view where the book shows no other. */
  opened(key: string): ViewRole {
    const known = this.roles.get(key);
    if (known) return known;
    const { sha256, number } = viewOf(key);
    const role = new ViewRole(key, number, this.keysOf(sha256).length === 0);
    this.roles.set(key, role);
    this.last.set(sha256, key);
    return role;
  }

  /** The view `key` went: where it was the book's, the open view of the lowest number becomes the book's. Returns whether `key` was the book's. */
  closed(key: string): boolean {
    const role = this.roles.get(key);
    if (!role) return false;
    this.roles.delete(key);
    const { sha256 } = viewOf(key);
    const rest = this.keysOf(sha256).map((each) => this.roles.get(each)).filter((each) => each !== undefined).sort((a, b) => a.number - b.number);
    if (role.keepsBook) rest[0]?.promote();
    if (this.last.get(sha256) === key) {
      const next = rest.at(-1)?.key;
      if (next) this.last.set(sha256, next);
      else this.last.delete(sha256);
    }
    return role.keepsBook;
  }

  /** The view `key` was used: the book's card and a link from a note go to it. */
  used(key: string): void {
    if (this.roles.has(key)) this.last.set(viewOf(key).sha256, key);
  }

  /** The view the book is shown in: the one used last, else its own. */
  target(sha256: string): string {
    return this.last.get(sha256) ?? viewKey(sha256);
  }

  /** The key of a new view of the book; `null` where it has as many as it may. */
  next(sha256: string): string | null {
    const number = freeView(this.keysOf(sha256).map((key) => viewOf(key).number));
    return number === null ? null : viewKey(sha256, number);
  }

  /** The keys of the book's views shown now. */
  keysOf(sha256: string): string[] {
    return [...this.roles.keys()].filter((key) => viewOf(key).sha256 === sha256);
  }

  /** The number a view's name shows: none while it is the book's only view, nor for the book's own view. */
  shownNumber(key: string): number | null {
    const { sha256, number } = viewOf(key);
    const open = this.keysOf(sha256);
    if (open.length <= 1 || this.roles.get(key)?.keepsBook) return null;
    if (number > 1) return number;
    const taken = new Set(open.flatMap((each) => {
      const other = this.roles.get(each);
      return other && !other.keepsBook && other.number > 1 ? [other.number] : [];
    }));
    for (let shown = 2; ; shown++) if (!taken.has(shown)) return shown;
  }
}
