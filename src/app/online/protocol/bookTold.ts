/**
 * How new what a page was told of its player's own book is (`at`): one number a player, given by the GM's Atlas, that
 * rises with every message that changes what their page holds of that book (the whole book, each part of it, the bag,
 * an item handed over, the statblock, the answer to a write), as `max(last + 1, the GM's clock in ms)`, so also from
 * one table to the next. A player has one live connection, which gets the messages in order: a page holds all that
 * was told up to the number of the last it heard, from the first whole book it heard on that connection on. A whole
 * book that reads as the last thing told keeps its number, and the statblock that follows it has the same. The book
 * saved for the time no table is open says it in its `book` message, and every settling of writes that waited on the
 * server says one (`SettleWaitingRequest.at`): a book with that number or a higher one holds what was settled. From
 * `WAITING_EDITS_GM_LEVEL` on.
 */
export type Told<M> = M & { readonly at?: number };

/** The messages that carry it. */
const TOLD: readonly unknown[] = ['book', 'book-sheet', 'book-item', 'book-statblock', 'book-map', 'book-quests', 'book-bag', 'book-taken'];

/** Whether a message of this type carries it. */
export const isToldType = (t: unknown): boolean => TOLD.includes(t);

/** The highest number a book is told by: far above any clock in milliseconds, and far below the largest whole number, so a count may go on from any it was told. */
export const MAX_AT = 10 ** 15;

export const isAt = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_AT;

/** A message as read, with the number `value` was sent with where it is one that carries it. */
export function withAt<M extends { readonly t: string }>(message: M, value: Readonly<Record<string, unknown>>): Told<M> {
  return isToldType(message.t) && isAt(value.at) ? { ...message, at: value.at } : message;
}
