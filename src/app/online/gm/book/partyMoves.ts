import { MAX_BOOK_ITEMS, MAX_PURSE_ROWS, MAX_TOKEN_VALUE, withoutItem, type BookItem, type PartyMove, type PartyRefusal, type PurseRow } from '../../protocol/index.ts';
import type { StoredBook } from './bookStore.ts';

/** The book the campaign's party keeps its inventory in: no library token's id and no player's own book is called so. */
export const PARTY_BOOK = 'party:inventory';

/** Two books after something went from one to the other. */
export interface Moved {
  readonly from: StoredBook;
  readonly to: StoredBook;
}

const isMoved = (outcome: Moved | PartyRefusal): outcome is Moved => typeof outcome === 'object';

/**
 * Items gone from one book to another, handed over `at`: what the first no longer holds is passed
 * over, and `gone` where it holds none of them; `full` where the second has no room for all. An item
 * leaves the slot it lay in.
 */
export function moveItems(from: StoredBook, to: StoredBook, ids: readonly string[], at: number): Moved | PartyRefusal {
  const wanted = new Set(ids);
  const moving = from.items.filter((item) => wanted.has(item.id)).map((item): BookItem => ({ ...item, at }));
  if (moving.length === 0) return 'gone';
  if (to.items.length + moving.length > MAX_BOOK_ITEMS) return 'full';
  const left = moving.reduce((book, item) => withoutItem(book, item.id) ?? book, from);
  return { from: left, to: { ...to, items: [...to.items, ...moving] } };
}

const coinKey = (name: string): string => name.trim().toLowerCase();

/** A purse with `amount` more of a coin (less, below 0): the coin of that name in any case, else a new row. */
function withCoins(purse: readonly PurseRow[], coin: string, amount: number): readonly PurseRow[] | PartyRefusal {
  const held = purse.find((row) => coinKey(row.name) === coinKey(coin));
  const next = (held?.amount ?? 0) + amount;
  if (next < 0) return 'gone';
  if (next > MAX_TOKEN_VALUE || (held === undefined && purse.length >= MAX_PURSE_ROWS)) return 'full';
  return held === undefined ? [...purse, { name: coin.trim(), amount: next }] : purse.map((row) => (row === held ? { ...row, amount: next } : row));
}

/** `amount` coins of one kind gone from one purse to another: `gone` where the first holds fewer. */
export function moveCoins(from: StoredBook, to: StoredBook, coin: string, amount: number): Moved | PartyRefusal {
  const left = withCoins(from.purse, coin, -amount);
  if (typeof left === 'string') return left;
  // Named as the purse it leaves names it.
  const name = from.purse.find((row) => coinKey(row.name) === coinKey(coin))?.name ?? coin;
  const filled = withCoins(to.purse, name, amount);
  return typeof filled === 'string' ? filled : { from: { ...from, purse: left }, to: { ...to, purse: filled } };
}

/** A character's bag and the party's inventory after a player's move between them, or why it cannot be made. */
export function afterPartyMove(bag: StoredBook, party: StoredBook, move: PartyMove, at: number): { readonly bag: StoredBook; readonly party: StoredBook } | PartyRefusal {
  const gives = move.t === 'book-party-give' || (move.t === 'book-party-coins' && move.amount > 0);
  const [from, to] = gives ? [bag, party] : [party, bag];
  const outcome = move.t === 'book-party-coins' ? moveCoins(from, to, move.coin, Math.abs(move.amount)) : moveItems(from, to, move.items, at);
  if (!isMoved(outcome)) return outcome;
  const after = gives ? { bag: outcome.from, party: outcome.to } : { bag: outcome.to, party: outcome.from };
  // The player keeps the rows of their own purse; the party's shows only the coins there are.
  return { bag: after.bag, party: { ...after.party, purse: after.party.purse.filter((row) => row.amount > 0) } };
}
