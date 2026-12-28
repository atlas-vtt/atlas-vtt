import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import { inventoryAt, onInventoryChange, type InventoryPlace } from '../../../campaigns/inventory/campaignInventories';
import type { StoredBook } from '../../../online/gm/book/bookStore';

/** An inventory as it is now, followed as the GM, a running table or another device changes it. */
export function useInventory(app: App, { campaignId, key }: InventoryPlace): StoredBook {
  const read = useRef<{ readonly text: string; readonly book: StoredBook } | null>(null);
  const subscribe = useCallback((listener: () => void) => onInventoryChange(app, campaignId, listener), [app, campaignId]);
  // The file is read anew each time: a book that says the same stays the same object.
  const snapshot = useCallback((): StoredBook => {
    const book = inventoryAt(app, { campaignId, key });
    const text = JSON.stringify(book);
    if (read.current?.text !== text) read.current = { text, book };
    return read.current.book;
  }, [app, campaignId, key]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
