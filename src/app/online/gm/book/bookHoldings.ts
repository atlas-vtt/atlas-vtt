import { MAX_BOOK_ITEMS, settledEquipped, withoutItem, type Equipped } from '../../protocol/index.ts';
import { randomHex } from '../../../utils/randomHex';
import type { StoredBook, StoredItem } from './bookStore.ts';

/*
 * The one way items come into a book and leave it, whoever moves them: a gift, a move between two
 * books, the GM's own edit, an Undo, the books of an older Atlas. Here alone is decided under which id
 * an item lies in a book, how many a book takes, and what stays worn.
 */

/** An id for an item just made. */
export const newItemId = (): string => randomHex(12);

/** How many items more a book takes. */
export const roomIn = (book: Pick<StoredBook, 'items'>): number => Math.max(0, MAX_BOOK_ITEMS - book.items.length);

/**
 * A book with `items` at its end, or null where it has no room for all of them. An item whose id the
 * book already has gets a new one: an older Atlas gave two characters of one artwork copies of the same
 * items, and a book with an id twice is read by no page. `worn` names what of them was worn: it is
 * again where its slot is still shown and free. Whatever is handed in, the book then holds no id twice,
 * and no slot or worn item twice (`settledEquipped`): what the book has worn already stays as it is.
 */
export function withItems(book: StoredBook, items: readonly StoredItem[], worn: readonly Equipped[] = []): StoredBook | null {
  if (items.length > roomIn(book)) return null;
  const ids = new Set(book.items.map(({ id }) => id));
  const idNow = new Map<string, string>();
  const added = items.map((item): StoredItem => {
    const id = ids.has(item.id) ? newItemId() : item.id;
    ids.add(id);
    idNow.set(item.id, id);
    return { ...item, id };
  });
  const held = [...book.items, ...added];
  return { ...book, items: held, equipped: settledEquipped([...book.equipped, ...worn.map(({ slot, item }) => ({ slot, item: idNow.get(item) ?? item }))], book.slots, held) };
}

/** A book without the items of `ids`, each out of the slot it lay in; one it does not hold is passed over. */
export const withoutItems = (book: StoredBook, ids: readonly string[]): StoredBook => ids.reduce((left, id) => withoutItem(left, id) ?? left, book);
