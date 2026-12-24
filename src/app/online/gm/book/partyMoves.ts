import { coinKey, itemStacks, MAX_PURSE_ROWS, MAX_TOKEN_VALUE, type PartyMove, type PartyRefusal, type PurseRow } from '../../protocol/index.ts';
import { roomIn, withItems, withoutItems } from './bookHoldings.ts';
import type { StoredBook, StoredItem } from './bookStore.ts';
import { roomForPlayer } from './playerItems.ts';

/** The book the campaign's party keeps its inventory in: no library token's id and no player's own book is called so. */
export const PARTY_BOOK = 'party:inventory';

/** Two books after something went from one to the other, and how many items did. */
export interface Moved {
  readonly from: StoredBook;
  readonly to: StoredBook;
  readonly count: number;
}

const isMoved = (outcome: Moved | PartyRefusal): outcome is Moved => typeof outcome === 'object';

/**
 * Items gone from one book to another, handed over `at`, as many as the second has room for, the first
 * of `ids` first: what the first book no longer holds is passed over, and `gone` where it holds none of
 * them; `full` where the second has no room at all. An item leaves the slot it lay in, and has its id
 * still unless the second book had it already. `room` says how many there is room for: for the GM's own
 * moves as many as a book holds items.
 */
export function moveItems(from: StoredBook, to: StoredBook, ids: readonly string[], at: number, room: (to: StoredBook, wanted: readonly StoredItem[]) => number = roomIn): Moved | PartyRefusal {
  const held = new Map(from.items.map((item) => [item.id, item]));
  const wanted = ids.flatMap((id) => held.get(id) ?? []);
  if (wanted.length === 0) return 'gone';
  const moving = wanted.slice(0, room(to, wanted));
  const filled = moving.length === 0 ? null : withItems(to, moving.map((item): StoredItem => ({ ...item, at })));
  return filled === null ? 'full' : { from: withoutItems(from, moving.map(({ id }) => id)), to: filled, count: moving.length };
}

/** The copies a player's move means: those it names that are still there, then others of the same stack, `count` of them at most. A worn copy goes only where it is named. */
function copiesMeant(from: StoredBook, { items, count }: Extract<PartyMove, { readonly items: unknown }>): readonly string[] {
  const held = new Set(from.items.map(({ id }) => id));
  const named = items.filter((id) => held.has(id));
  if (named.length >= count) return named.slice(0, count);
  const stack = itemStacks(from.items, new Set(from.equipped.map(({ item }) => item))).find(({ ids }) => ids.some((id) => named.includes(id)));
  return [...new Set([...named, ...(stack?.ids ?? [])])].slice(0, count);
}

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
  return typeof filled === 'string' ? filled : { from: { ...from, purse: left }, to: { ...to, purse: filled }, count: 0 };
}

/** A character's bag and the party's inventory after a player's move between them; `short` where some of the copies had no room there, with how many went. */
export interface PartyMoved {
  readonly bag: StoredBook;
  readonly party: StoredBook;
  readonly short?: { readonly moved: number };
}

/** What a player's move between their bag and the party's inventory comes to, or why nothing moves. */
export function afterPartyMove(bag: StoredBook, party: StoredBook, move: PartyMove, at: number): PartyMoved | PartyRefusal {
  const gives = move.t === 'book-party-give' || (move.t === 'book-party-coins' && move.amount > 0);
  const [from, to] = gives ? [bag, party] : [party, bag];
  const copies = move.t === 'book-party-coins' ? [] : copiesMeant(from, move);
  const outcome = move.t === 'book-party-coins' ? moveCoins(from, to, move.coin, Math.abs(move.amount)) : moveItems(from, to, copies, at, roomForPlayer);
  if (!isMoved(outcome)) return outcome;
  const after = gives ? { bag: outcome.from, party: outcome.to } : { bag: outcome.to, party: outcome.from };
  // The player keeps the rows of their own purse; the party's shows only the coins there are.
  return { bag: after.bag, party: { ...after.party, purse: after.party.purse.filter((row) => row.amount > 0) }, ...(outcome.count < copies.length && { short: { moved: outcome.count } }) };
}
