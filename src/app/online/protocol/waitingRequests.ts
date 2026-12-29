import { isWriter, type WriteOutcome } from './bookTaken.ts';
import { SECRET_PATTERN } from './relay.ts';
import { isRecord } from './shape.ts';
import { count, handedWrite, inOrder, isCount, isPlayer, listOf, newWrite, type HandedWrite, type NewWrite } from './waitingList.ts';

/**
 * What pages and the GM's Atlas ask of a player's list (`waitingList.ts`), each a `POST` under `/api/tables/<code>/waiting`.
 * A page names whose list it means (`player`) beside the key that reads that player's book: a key of another player's
 * is no key for it. A page's request that reads no list is the one 404, which says nothing of the list: a key of an
 * older code, a late answer, another player's key. Only the key that holds the player's own seat at the running table
 * is told that their books are gone: 410.
 */

/** The body of `POST /api/tables/<code>/waiting`: whose list, and a key that reads their book. `have`: the `rev` the page holds. */
export interface ReadListRequest {
  readonly key: string;
  readonly player: string;
  readonly have?: number;
}

/**
 * The body of `POST /api/tables/<code>/waiting/put`: one batch of a browser into the list of `player`, by a key that reads
 * their book, taken whole or not at all. `by`, `b`:
 * the browser and its batches' count, by which one that comes again is answered and not done twice. `drop`: places of
 * writes that go, `open` or failed; only of the list at `rev`. 409 with the `PlayerList` of now, nothing done and `b`
 * free again: for another `rev` where one is named, and where a write needs one that failed or is not there; one of the same batch before it counts as there.
 */
export interface PutWritesRequest {
  readonly key: string;
  readonly player: string;
  readonly by: string;
  readonly b: number;
  readonly rev?: number;
  readonly drop?: readonly number[];
  readonly writes: readonly NewWrite[];
}

/**
 * The answer to a batch that is in: the `rev` it made, the place of the first of its writes, the others following one by
 * one, and `was`, the `rev` it went in over: a page that held that one knows the list after it without reading it. The
 * same however often it comes.
 */
export interface PutAnswer {
  readonly rev: number;
  readonly seq: number;
  readonly was?: number;
}

/** The body of `POST /api/tables/<code>/waiting/collect`. `table`: as in `SaveBookRequest`, the running table that takes them. */
export interface CollectWaitingRequest {
  readonly table: string;
}

/** A player's unsettled writes in their order, those handed out before among them, and the last place given (0: none). */
export interface CollectedPlayer {
  readonly player: string;
  readonly last: number;
  readonly writes: readonly HandedWrite[];
}

/** Every player with a saved book. `more`: other players' writes did not fit, and are to be collected once these are settled; their players are left out. */
export interface CollectedWaiting {
  readonly players: readonly CollectedPlayer[];
  readonly more?: true;
}

/** The body of `POST /api/tables/<code>/waiting/settle`: what became of writes that were handed out, sent once what they changed is on the GM's disk. */
export interface SettleWaitingRequest {
  readonly table: string;
  readonly player: string;
  readonly settled: readonly { readonly seq: number; readonly outcome: WriteOutcome }[];
}

const isKey = (value: unknown): value is string => typeof value === 'string' && SECRET_PATTERN.test(value);
const HASH = /^[0-9a-f]{64}$/;
const isTable = (value: unknown): value is string => typeof value === 'string' && HASH.test(value);
const OUTCOMES: readonly unknown[] = ['taken', 'refused', 'both'];

export function parseReadList(value: unknown): ReadListRequest | null {
  if (!isRecord(value) || !isKey(value.key) || !isPlayer(value.player) || (value.have !== undefined && !isCount(value.have))) return null;
  return { key: value.key, player: value.player, ...(value.have !== undefined && { have: value.have }) };
}

export function parsePutWrites(value: unknown): PutWritesRequest | null {
  if (!isRecord(value) || !isKey(value.key) || !isPlayer(value.player) || !isWriter(value.by) || !isCount(value.b) || value.b === 0) return null;
  const [drop, writes] = [value.drop === undefined ? [] : listOf(value.drop, count), listOf(value.writes, newWrite)];
  if (drop === null || writes === null || (value.rev !== undefined && !isCount(value.rev)) || (drop.length > 0 && value.rev === undefined)) return null;
  return { key: value.key, player: value.player, by: value.by, b: value.b, ...(value.rev !== undefined && { rev: value.rev }), ...(drop.length > 0 && { drop }), writes };
}

export function parseCollectWaiting(value: unknown): CollectWaitingRequest | null {
  return isRecord(value) && isTable(value.table) ? { table: value.table } : null;
}

export function parseSettleWaiting(value: unknown): SettleWaitingRequest | null {
  if (!isRecord(value) || !isTable(value.table) || !isPlayer(value.player)) return null;
  const settled = listOf(value.settled, (entry) => (isRecord(entry) && isCount(entry.seq) && OUTCOMES.includes(entry.outcome) ? { seq: entry.seq, outcome: entry.outcome as WriteOutcome } : null));
  return settled === null ? null : { table: value.table, player: value.player, settled };
}

export function parsePutAnswer(value: unknown): PutAnswer | null {
  if (!isRecord(value) || !isCount(value.rev) || !isCount(value.seq) || (value.was !== undefined && !isCount(value.was))) return null;
  return { rev: value.rev, seq: value.seq, ...(value.was !== undefined && { was: value.was }) };
}

/** What was collected as the GM's Atlas reads it: a player whose writes do not read is left out, and stays to be collected. */
export function parseCollectedWaiting(value: unknown): CollectedWaiting | null {
  if (!isRecord(value) || !Array.isArray(value.players)) return null;
  const players = value.players.flatMap((entry: unknown): CollectedPlayer[] => {
    if (!isRecord(entry) || !isPlayer(entry.player) || !isCount(entry.last)) return [];
    const writes = inOrder(entry.writes, handedWrite);
    return writes === null ? [] : [{ player: entry.player, last: entry.last, writes }];
  });
  return { players, ...(value.more === true && { more: true as const }) };
}
