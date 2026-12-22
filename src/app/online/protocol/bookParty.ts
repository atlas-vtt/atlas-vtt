import { distinct, isBookId, MAX_BOOK_ITEMS, MAX_COIN_NAME, parseBookItem, parseList, parsePurse, type BookItem, type PurseRow } from './bookItems.ts';
import { parseBookSlots, parseEquipped, settledEquipped, type BookSlots, type Equipped } from './bookSlots.ts';
import { bookLine } from './bookText.ts';
import { isRecord } from './shape.ts';
import { MAX_TOKEN_VALUE } from './tokenUI.ts';

/**
 * The party's inventory: what the campaign's players own together. The GM's Atlas keeps it and decides
 * every move: an item is in one place at a time, so of two players who reach for it at once the first
 * takes it and the second is told that it is gone.
 */

/** From this GM level on the party has an inventory of its own. A GM below it sends none and leaves the moves unread. */
export const PARTY_GM_LEVEL = 20;
/** The most copies one move names, which fit one frame of a player's; how many go is a number beside them. */
export const MAX_PARTY_MOVE = 100;

/** What the party owns together. */
export interface PartyInventory {
  readonly items: readonly BookItem[];
  readonly purse: readonly PurseRow[];
}

/** What a character carries: its items, its purse, and what is worn where. */
export interface BookBag extends PartyInventory {
  readonly slots: BookSlots;
  readonly equipped: readonly Equipped[];
}

/** Why a move was not made, or not for all copies: what it named is not there any more, or what it goes to holds no more. */
export type PartyRefusal = 'gone' | 'full';

/**
 * Sent to the players: the party's inventory, to everyone, whenever it changed; the bag of their
 * character whole, to one whose page reads it (`book-parts` with `bag`), when it changed by another
 * hand than theirs or by a move; and to one whose move was not made whole, why.
 *
 * `heard` is the number of the last of the page's own edits of the bag (`NumberedEdit`) that is in it:
 * a bag that left the GM before a later one arrived there does not hold it, and the page lays it over.
 * `item` is the first copy the move named (none for coins), `moved` how many of its copies went all the same.
 */
export type PartyMessage =
  | { readonly t: 'book-party'; readonly party: PartyInventory }
  | { readonly t: 'book-bag'; readonly bag: BookBag; readonly heard: number }
  | { readonly t: 'book-party-refused'; readonly reason: PartyRefusal; readonly item?: string; readonly moved?: number };

/** The number an edit of the bag carries, higher than that of every edit before it; a GM that counts none leaves it unread. */
export interface NumberedEdit {
  readonly edit: number;
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;

/** The number of a player's edit as the GM reads it; null for one without. */
export const editNumber = (value: Record<string, unknown>): number | null => (isCount(value.edit) ? value.edit : null);

/** The number of the last of the page's edits that is in a book or bag, 0 for none; undefined where the GM does not say. */
export const heardNumber = (value: Record<string, unknown>): number | undefined => (value.heard === 0 || isCount(value.heard) ? value.heard : undefined);

/**
 * A move a player asks for between their character's bag and the party's inventory: `count` copies of
 * an item, given or taken, or coins of one kind (above 0 into the party's purse, below 0 out of it).
 * `items` are copies by id, the first to go first; where more go than are named or are left of those,
 * others that read alike go with them. As many go as there is room for. Nothing has moved until the
 * GM's Atlas answers with both sides as they are then.
 */
export type PartyMove =
  | { readonly t: 'book-party-give' | 'book-party-take'; readonly items: readonly string[]; readonly count: number }
  | { readonly t: 'book-party-coins'; readonly coin: string; readonly amount: number };

const MESSAGES: readonly unknown[] = ['book-party', 'book-bag', 'book-party-refused'];
const MOVES: readonly unknown[] = ['book-party-give', 'book-party-take', 'book-party-coins'];

export const isPartyMessageType = (t: unknown): t is PartyMessage['t'] => MESSAGES.includes(t);
export const isPartyMoveType = (t: unknown): t is PartyMove['t'] => MOVES.includes(t);
export const isPartyMove = (message: { readonly t: string }): message is PartyMove => isPartyMoveType(message.t);

function parseParty(value: unknown): PartyInventory | null {
  if (!isRecord(value)) return null;
  const items = distinct(parseList(value.items, MAX_BOOK_ITEMS, parseBookItem));
  const purse = parsePurse(value.purse);
  return items === null || purse === null ? null : { items, purse };
}

function parseBag(value: unknown): BookBag | null {
  const held = parseParty(value);
  const slots = isRecord(value) ? parseBookSlots(value.slots) : null;
  const equipped = isRecord(value) ? parseEquipped(value.equipped) : null;
  return held === null || slots === null || equipped === null ? null : { ...held, slots, equipped: settledEquipped(equipped, slots, held.items) };
}

/** A message about the party's inventory as the page reads it, or null for anything malformed. */
export function parsePartyMessage(value: Record<string, unknown>): PartyMessage | null {
  if (value.t === 'book-party') {
    const party = parseParty(value.party);
    return party === null ? null : { t: 'book-party', party };
  }
  if (value.t === 'book-bag') {
    const bag = parseBag(value.bag);
    return bag === null ? null : { t: 'book-bag', bag, heard: heardNumber(value) ?? 0 };
  }
  if (value.t !== 'book-party-refused' || (value.reason !== 'gone' && value.reason !== 'full')) return null;
  return { t: 'book-party-refused', reason: value.reason, ...(isBookId(value.item) && { item: value.item }), ...(isCount(value.moved) && { moved: value.moved }) };
}

/** A player's move as the GM reads it, cleaned: each copy named once and no more of them than a book holds, a whole number of coins; null for anything malformed. */
export function parsePartyMove(value: Record<string, unknown>): PartyMove | null {
  if (value.t === 'book-party-coins') {
    const coin = bookLine(value.coin, MAX_COIN_NAME);
    const { amount } = value;
    return coin === null || typeof amount !== 'number' || !Number.isInteger(amount) || amount === 0 || Math.abs(amount) > MAX_TOKEN_VALUE ? null : { t: 'book-party-coins', coin, amount };
  }
  if (value.t !== 'book-party-give' && value.t !== 'book-party-take') return null;
  const items = parseList(value.items, MAX_PARTY_MOVE, (id) => (isBookId(id) ? id : null));
  if (items === null || items.length === 0 || new Set(items).size !== items.length || !isCount(value.count) || value.count > MAX_BOOK_ITEMS) return null;
  return { t: value.t, items, count: value.count };
}
