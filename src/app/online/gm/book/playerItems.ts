import { copyIds, itemsAdded, roomFor, type ItemAddMessage } from '../../protocol/index.ts';
import { withItems } from './bookHoldings.ts';
import type { StoredBook, StoredItem } from './bookStore.ts';

/** A book with what a player added to it, and how many copies of it there was room for. */
export interface PlayerAdded {
  readonly book: StoredBook;
  readonly added: number;
}

/**
 * A book with the copies of an item the player `by` wrote, as many as there is room for, or null where
 * there is room for none. One that comes again, its answer lost, finds itself there and adds nothing.
 */
export function withPlayerItems(book: StoredBook, message: ItemAddMessage, by: string, at: number): PlayerAdded | null {
  const known = new Set(copyIds(message.id, message.count));
  const there = book.items.filter(({ id }) => known.has(id)).length;
  if (there > 0) return { book, added: there };
  const copies = itemsAdded(message, at).map((item): StoredItem => ({ ...item, by }));
  const added = roomFor(book.items, copies);
  const filled = added === 0 ? null : withItems(book, copies.slice(0, added));
  return filled === null ? null : { book: filled, added };
}
