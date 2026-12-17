import type { TFile } from 'obsidian';
import type { BookMenuItem, BookProvider, BookStatus } from '../api/apiTypes';

/**
 * The plugin that provides books (`books.setProvider`), one at a time: a later one takes the place of an earlier
 * one. Atlas only ever calls it through `providerCalls`, so a failure in the plugin's code stays its own.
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

/** Runs another plugin's code so that its failure stays its own; `fallback` when it threw. */
function guarded<T>(what: string, run: () => T, fallback: T): T {
  try {
    return run();
  } catch (error) {
    console.error(`[Atlas] The book provider failed to ${what}`, error);
    return fallback;
  }
}

/** What Atlas asks of a provider, each call guarded (`apiBooks.ts` has checked its answers' shapes). */
export const providerCalls = {
  open: (provider: BookProvider, bookId: string): void => guarded('open a book', () => provider.open(bookId), undefined),
  add: (provider: BookProvider, collectionId: string): void => guarded('add a book', () => provider.add(collectionId), undefined),
  drop: (provider: BookProvider, file: File | TFile, collectionId: string): void => guarded('take a dropped file', () => provider.drop(file, collectionId), undefined),
  status: (provider: BookProvider, bookId: string): BookStatus | null => guarded('tell a book\'s status', () => provider.status(bookId), null),
  menu: (provider: BookProvider, bookId: string): readonly BookMenuItem[] => guarded('list a book\'s menu', () => provider.menu?.(bookId) ?? [], []),
  /** Follows the provider's changes; a provider whose `subscribe` fails is followed by nothing. */
  subscribe: (provider: BookProvider, listener: () => void): (() => void) => {
    const unsubscribe = guarded('follow its books', () => provider.subscribe(listener), null);
    return () => { if (unsubscribe) guarded('stop following its books', unsubscribe, undefined); };
  },
  collectionChanged: (provider: BookProvider, bookId: string, collectionId: string): void =>
    guarded('follow a book to its collection', () => provider.collectionChanged(bookId, collectionId), undefined),
  forget: async (provider: BookProvider, bookId: string): Promise<void> => {
    try {
      await provider.forget(bookId);
    } catch (error) {
      console.error('[Atlas] The book provider failed to forget a book', error);
    }
  },
};
