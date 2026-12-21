import type { AtlasBookSummary } from './atlasBooks';

/**
 * The names Atlas's library gave the books when it last listed them, the user's own where they renamed one there.
 * Atlas's list answers only once it has read its books, so the names are kept from the last list instead of asked for.
 */
export class AtlasBookNames {
  private names: ReadonlyMap<string, string> = new Map();
  private readonly listeners = new Set<() => void>();
  private readonly asks = new Set<() => void>();

  /** The book's name in Atlas's library; `null` where Atlas listed no such book, or none yet. */
  name(id: string): string | null {
    return this.names.get(id) ?? null;
  }

  /** What Atlas listed now; listeners hear of it where a name changed. */
  set(books: readonly AtlasBookSummary[]): void {
    const next = new Map(books.map((book) => [book.id, book.name]));
    if (next.size === this.names.size && [...next].every(([id, name]) => this.names.get(id) === name)) return;
    this.names = next;
    for (const listener of this.listeners) listener();
  }

  /**
   * A panel shows or the stash opens, and wants the names as they are now: Atlas tells of no rename on its Books tab, so
   * whoever lists Atlas's books lists them again. The list is Atlas's in memory once read.
   */
  ask(): void {
    for (const listener of [...this.asks]) listener();
  }

  /** Calls `listener` on every `ask`. */
  onAsk(listener: () => void): () => void {
    this.asks.add(listener);
    return () => this.asks.delete(listener);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
