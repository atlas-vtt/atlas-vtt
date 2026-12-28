/**
 * `books.json` in a campaign's folder: what the players of the campaign wrote into the books of
 * their characters. `{ format, campaignId, books: { <library token id>: { items, notes, pins,
 * purse, slots, equipped } }, beside: { <the same>: { items, notes, pins, taken } } }`, with `beside` for
 * what an Atlas before 0.25 does not know of a book (`besideBook.ts`). A book is its character's, so whoever plays that character next
 * finds it again, and it follows the library token, not its artwork. What a player writes
 * themselves (notes and pins) lies in a book of their own, `player:<player id>`, which no library
 * token's id is, and which an older Atlas never reads or touches. Fields Atlas does not know are kept.
 */

import { isEmptyBook, readStoredBook, type StoredBook } from '../../online/gm/book/bookStore';
import type { RecordLayout, StoredRecord } from '../../services/recordFiles/recordLayout';
import { campaignFileLayout } from '../campaignFileLayout';
import { isAssetId } from '../campaignValues';
import { isRecord } from '../../utils/guards';
import { joinBook, splitBook } from './besideBook';

export const BOOKS_FILE = 'books.json';
/** The format this Atlas writes; a file of a later one is read and never written. */
export const BOOKS_FORMAT = 1;

/** A books file as stored, with its `campaignId` as the record's id. */
export type StoredBooks = StoredRecord;

const FILE = campaignFileLayout({ file: BOOKS_FILE, format: BOOKS_FORMAT, kind: 'campaign books' });

/** Whether `path` is a books file: `books.json` directly in a campaign's folder. */
export const isBooksPath = FILE.isPath;

/** The books file of the campaign whose folder is `folder`. */
export const booksPathIn = FILE.pathIn;

/** A books file lies in its campaign's folder (see `campaignFileLayout`). */
export const BOOKS_LAYOUT: RecordLayout<StoredBooks> = FILE.layout;

/** Whether this Atlas may write the file: one of a later format is only read. */
export const isWritable: (stored: StoredBooks) => boolean = FILE.isWritable;

/** An empty books file for a campaign. */
export const emptyBooks = (campaignId: string): StoredBooks => ({ id: campaignId, campaignId, books: {} });

/** Whether a book can be kept in the file under this key: a library token's id, or a player's own (`ownBookOf`). */
export const isBookKey = isAssetId;

/** What stands under `key` in a part of the file. */
const entryOf = (part: unknown, key: string): unknown => (isRecord(part) && Object.hasOwn(part, key) ? part[key] : undefined);

/** A part of the file with `key` set to `value`, or without it; every other entry stays exactly as the file held it. */
function withEntry(part: unknown, key: string, value: object | undefined): Record<string, unknown> {
  const { [key]: _removed, ...others } = isRecord(part) ? part : {};
  return value === undefined ? others : { ...others, [key]: value };
}

/** The book of the character `characterId` the file holds; undefined for none. */
export function bookIn(stored: StoredBooks, characterId: string): StoredBook | undefined {
  return readStoredBook(joinBook(entryOf(stored.books, characterId), entryOf(stored.beside, characterId))) ?? undefined;
}

/** The characters whose book is not the same object in both files, so it may read otherwise. */
export function booksApart(a: StoredBooks | undefined, b: StoredBooks | undefined): string[] {
  const keys = new Set([a, b].flatMap((stored) => [stored?.books, stored?.beside].flatMap((part) => (isRecord(part) ? Object.keys(part) : []))));
  return [...keys].filter((key) => entryOf(a?.books, key) !== entryOf(b?.books, key) || entryOf(a?.beside, key) !== entryOf(b?.beside, key));
}

/**
 * The file with the book of `characterId` set to `book` (removed when it is empty); every other
 * character's entry stays exactly as the file held it.
 */
export function withBook(stored: StoredBooks, characterId: string, book: StoredBook): StoredBooks {
  if (!isWritable(stored) || !isBookKey(characterId)) return stored;
  const parts = splitBook(book);
  const { beside: _before, ...rest } = stored;
  const beside = withEntry(stored.beside, characterId, parts.beside);
  return { ...rest, books: withEntry(stored.books, characterId, isEmptyBook(parts.book) ? undefined : parts.book), ...(Object.keys(beside).length > 0 && { beside }) };
}
