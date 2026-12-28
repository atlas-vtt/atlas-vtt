import { copyIds, itemsAdded, roomFor, type ItemAddMessage } from '../../protocol/index.ts';
import { withItems } from './bookHoldings.ts';
import { itemForPlayers } from './bookItem.ts';
import type { StoredBook, StoredItem } from './bookStore.ts';

/** How many of `coming` a player may put into a book: as their page counts it, so nothing they do not see of it counts. */
export const roomForPlayer = (book: StoredBook, coming: readonly StoredItem[]): number => roomFor(book.items.map(itemForPlayers), coming.map(itemForPlayers));

/** A book with what a player added to it, and how many copies of it there was room for; the same book where it was there already. */
export interface PlayerAdded {
  readonly book: StoredBook;
  readonly added: number;
}

/**
 * A book with the copies of an item the player `by` wrote, as many as there is room for, or null where
 * there is room for none, or the item they are copies of is gone. One that comes again, its answer lost, finds itself there and adds nothing.
 */
export function withPlayerItems(book: StoredBook, message: ItemAddMessage, by: string, at: number): PlayerAdded | null {
  const known = new Set(copyIds(message.id, message.count));
  if (book.items.some(({ id }) => known.has(id))) return { book, added: message.count };
  // A copy says what the item does and is by whoever wrote that: the GM's words open their links in it too.
  const copies = itemsAdded(message, at, book.items).map((item): StoredItem => (message.of === undefined ? { ...item, by } : item));
  const added = roomForPlayer(book, copies);
  const filled = added === 0 ? null : withItems(book, copies.slice(0, added));
  return filled === null ? null : { book: filled, added };
}
