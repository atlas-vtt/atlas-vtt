import { isAssetId } from './asset.ts';
import { parseGmMessage, type GmMessage } from './game.ts';
import { PLAYER_ID_PATTERN, playerName } from './identity.ts';
import { readLevel } from './level.ts';
import { parseLogEntry } from './logParse.ts';
import type { FoundEntry } from './log.ts';
import { SECRET_PATTERN } from './relay.ts';
import { isRecord } from './shape.ts';

/** How long a saved book, and every asset it names, is kept after it was last saved. */
export const SAVED_BOOK_DAYS = 180;
/** The largest saved book, as the UTF-8 bytes of its JSON; linked notes that do not fit are left out. */
export const MAX_SAVED_BOOK_BYTES = 1_500_000;
/** The most assets one saved book names. */
export const MAX_SAVED_ASSETS = 4_000;
/** The most linked notes one saved book holds. */
export const MAX_SAVED_NOTES = 1_000;

/** The messages a saved book is made of: what a page is sent of its player's book as it joins, and the notes its links open. */
const SAVED_TYPES = ['book', 'book-statblock', 'book-party', 'book-shared', 'book-links', 'linked-note'] as const;
export type SavedMessage = Extract<GmMessage, { readonly t: (typeof SAVED_TYPES)[number] }>;

/**
 * A player's whole book as the GM's Atlas saves it for the time no table is open: the messages their
 * page would be sent as it joins, in that order (the book first), a `linked-note` for every note its
 * links lead to, and the log's entries of the notes found at the world map's readable pins. It holds
 * nothing its player could not read at the table. The relay keeps it unread.
 */
export interface SavedBook {
  readonly v: 1;
  /** What the GM's Atlas serves (`GM_LEVEL`), which the page goes by until it hears otherwise. */
  readonly gmLevel: number;
  readonly messages: readonly SavedMessage[];
  readonly found: readonly FoundEntry[];
}

/** The body of `PUT /api/tables/<code>/books/<player>`: `assets`, every asset the book names (`assetIdsOf`), is kept as long as the book. */
export interface SaveBookRequest {
  readonly assets: readonly string[];
  readonly book: SavedBook;
}

/** The body of `POST /api/tables/<code>/book`: a key the player's browser holds, or the player's own code. `have`: the `savedAt` it holds already. */
export type ReadBookRequest = ({ readonly key: string } | { readonly code: string }) & { readonly have?: number };

/** The answer to it: whose book it is, when it was last saved (the relay's clock), and the book, or null where `have` is that time. `key`: a key that reads this book from now on, for a browser that gave the code. */
export interface ReadBookAnswer {
  readonly player: string;
  readonly name: string;
  readonly savedAt: number;
  readonly key?: string;
  readonly book: SavedBook | null;
}

const isSaved = (message: GmMessage | null): message is SavedMessage => message !== null && (SAVED_TYPES as readonly string[]).includes(message.t);

/** A saved book as a page reads it: a message or an entry it cannot read is left out; null without a whole book first. */
export function parseSavedBook(value: unknown): SavedBook | null {
  if (!isRecord(value) || value.v !== 1 || !Array.isArray(value.messages)) return null;
  const messages = value.messages.map(parseGmMessage).filter(isSaved);
  if (messages[0]?.t !== 'book') return null;
  const found = (Array.isArray(value.found) ? value.found : []).map(parseLogEntry).filter((entry): entry is FoundEntry => entry?.kind === 'found');
  return { v: 1, gmLevel: readLevel(value.gmLevel), messages, found };
}

/** The relay's answer as a page reads it; null for anything malformed. */
export function parseReadBookAnswer(value: unknown): ReadBookAnswer | null {
  if (!isRecord(value) || typeof value.player !== 'string' || !PLAYER_ID_PATTERN.test(value.player)) return null;
  const name = playerName(value.name);
  const book = value.book === null ? null : parseSavedBook(value.book);
  if (name === null || typeof value.savedAt !== 'number' || !Number.isFinite(value.savedAt) || (book === null && value.book !== null)) return null;
  return { player: value.player, name, savedAt: value.savedAt, ...(typeof value.key === 'string' && SECRET_PATTERN.test(value.key) && { key: value.key }), book };
}

/** Every asset id a value names, wherever it stands in it (`AssetRef.id` beside its `hash`). */
export function assetIdsOf(value: unknown, ids: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) for (const entry of value) assetIdsOf(entry, ids);
  else if (isRecord(value)) {
    if (isAssetId(value.id) && typeof value.hash === 'string') ids.add(value.id);
    for (const entry of Object.values(value)) assetIdsOf(entry, ids);
  }
  return ids;
}
