import type { SettingMount, TokenLookSource, TokenOverlay } from './apiTypes';

/** What other plugins added to one part of Atlas, in the order they added it; a new array on every change. */
export class Extensions<T> {
  private items: readonly T[] = [];
  private readonly listeners = new Set<() => void>();
  private changes = 0;

  add(item: T): () => void {
    this.items = [...this.items, item];
    this.notify();
    return () => {
      if (!this.items.includes(item)) return;
      this.items = this.items.filter((each) => each !== item);
      this.notify();
    };
  }

  list = (): readonly T[] => this.items;

  /** Counts the changes the listeners were told of, for a view that follows them (`useSyncExternalStore`). */
  version = (): number => this.changes;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  clear(): void {
    if (this.items.length === 0) return;
    this.items = [];
    this.notify();
  }

  /** Tells the listeners that what an item answers changed. */
  changed(): void {
    this.notify();
  }

  private notify(): void {
    this.changes += 1;
    for (const listener of [...this.listeners]) listener();
  }
}

/** Rows other plugins added to Appearance settings. */
export const appearanceSettings = new Extensions<SettingMount>();
/** Pictures other plugins draw over every token. */
export const tokenOverlays = new Extensions<TokenOverlay>();
/** What other plugins draw on single tokens. */
export const tokenLooks = new Extensions<TokenLookSource>();
