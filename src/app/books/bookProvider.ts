import type { BookProvider } from '../api/apiTypes';

/**
 * The plugin that provides books (`books.setProvider`), one at a time: a later one takes the place of an earlier
 * one. It is held as `books.setProvider` read it, every call guarded (`apiBooks.ts`).
 */
class BookProviderSlot {
  private current: BookProvider | null = null;
  private readonly listeners = new Set<() => void>();

  /** Registers `provider`; what it returns takes it out again, unless another took its place since. */
  set(provider: BookProvider): () => void {
    this.current = provider;
    this.notify();
    return () => {
      if (this.current !== provider) return;
      this.current = null;
      this.notify();
    };
  }

  readonly get = (): BookProvider | null => this.current;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  clear(): void {
    if (!this.current) return;
    this.current = null;
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

export const bookProvider = new BookProviderSlot();
