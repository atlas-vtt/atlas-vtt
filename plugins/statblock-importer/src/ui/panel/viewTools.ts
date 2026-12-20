import { useEffect, useSyncExternalStore } from 'react';
import type { BookSession } from '../../book/BookSession';

/**
 * Which view of a book has a tool on: one at a time, as the tools draw on the book's one session (its handout, its
 * tokens, its extraction). Kept while the plugin runs; nothing of it is stored.
 */
class ToolHolder {
  private holder: number | null = null;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): number | null => this.holder;

  /** View `view` has a tool on (`on`) or none. */
  hold(view: number, on: boolean): void {
    const next = on ? view : this.holder === view ? null : this.holder;
    if (next === this.holder) return;
    this.holder = next;
    for (const listener of this.listeners) listener();
  }
}

const holders = new WeakMap<BookSession, ToolHolder>();

function holderOf(job: BookSession): ToolHolder {
  let holder = holders.get(job);
  if (!holder) {
    holder = new ToolHolder();
    holders.set(job, holder);
  }
  return holder;
}

/** Whether another view of the book has a tool on; this view, `view`, says whether it has one (`on`). */
export function useToolElsewhere(job: BookSession, view: number, on: boolean): boolean {
  const holder = holderOf(job);
  const held = useSyncExternalStore(holder.subscribe, holder.getSnapshot);
  useEffect(() => {
    holder.hold(view, on);
    return () => holder.hold(view, false);
  }, [holder, view, on]);
  return held !== null && held !== view;
}
