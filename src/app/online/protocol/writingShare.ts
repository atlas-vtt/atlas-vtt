import { GM_AUTHOR } from './chat.ts';
import { PLAYER_ID_PATTERN } from './identity.ts';
import { MAX_CAMPAIGN_PLAYERS } from './seat.ts';

/**
 * Who reads a note or pin of a player's besides its author: the GM alone, everyone at the table (players who join later
 * too), or the GM and players named by id. A list is distinct and sorted, names at least one player, and holds
 * `GM_AUTHOR` where the GM reads it too; nobody is null. Each has this one form, since a write is matched by a hash of
 * who reads its thing (`wholeInBook`) and shares are compared by value. Only this module looks inside a share.
 */
export type WritingShare = 'gm' | 'all' | readonly string[];

/** How a share reads to people: nobody, the GM alone, everyone, or those it names. */
export type ShareKind = 'me' | 'gm' | 'all' | 'named';

/** From this GM level on a note or pin may be shared with players by name; an older GM is sent no such share. */
export const WRITING_READERS_GM_LEVEL = 21;

const isReader = (value: unknown): value is string => value === GM_AUTHOR || (typeof value === 'string' && PLAYER_ID_PATTERN.test(value));

const readersIn = (share: Exclude<WritingShare, 'all'> | null): readonly string[] => (share === null ? [] : share === 'gm' ? [GM_AUTHOR] : share);

/** The share of these readers, players' ids and `GM_AUTHOR`; null for nobody. */
export function shareOf(readers: Iterable<string>): WritingShare | null {
  const list = [...new Set(readers)].sort();
  if (list.length === 0) return null;
  return list.length === 1 && list[0] === GM_AUTHOR ? 'gm' : list;
}

/** A share as stored or sent, in its one form: null for nobody, undefined for anything malformed. */
export function parseWritingShare(value: unknown): WritingShare | null | undefined {
  if (value === null || value === 'gm' || value === 'all') return value;
  if (!Array.isArray(value) || value.length > MAX_CAMPAIGN_PLAYERS + 1 || !value.every(isReader)) return undefined;
  return shareOf(value);
}

export function shareKind(share: WritingShare | null): ShareKind {
  return share === null ? 'me' : typeof share === 'string' ? share : 'named';
}

/** Whether `reader`, a player's id or `GM_AUTHOR`, reads what is shared so. */
export function readsShare(share: WritingShare | null | undefined, reader: string): boolean {
  if (share === undefined || share === 'all') return share === 'all';
  return readersIn(share).includes(reader);
}

/** Whether a share lets anyone read who does not read under `held`. */
export function addsReaders(share: WritingShare | null, held: WritingShare | null): boolean {
  if (share === 'all' || held === 'all') return share === 'all' && held !== 'all';
  return readersIn(share).some((reader) => !readsShare(held, reader));
}

/** Who reads under both shares. */
export function commonShare(a: WritingShare | null, b: WritingShare | null): WritingShare | null {
  if (a === 'all' || b === 'all') return a === 'all' ? b : a;
  return shareOf(readersIn(a).filter((reader) => readsShare(b, reader)));
}

/** The share a GM before `WRITING_READERS_GM_LEVEL` knows that lets nobody read who does not under this one: the GM where they read it, else nobody. */
export function unnamedPart(share: WritingShare | null): WritingShare | null {
  return shareKind(share) !== 'named' ? share : readsShare(share, GM_AUTHOR) ? 'gm' : null;
}
