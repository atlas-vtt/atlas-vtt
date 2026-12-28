import { writeStamp, type WriteOutcome, type WriteStamp } from './bookTaken.ts';
import { PLAYER_ID_PATTERN } from './identity.ts';
import { SECRET_PATTERN } from './relay.ts';
import { isRecord } from './shape.ts';

/**
 * What a player changes in their saved book while no table is open waits on the relay, beside that book:
 * the page's queue, which the relay keeps unread and every device of the player works on, and the writes
 * the page made ready of it, each an edit with its stamp, in the order they are to be made. The GM's Atlas
 * collects the writes once its table runs, whether the player is there or not, makes them as it makes a
 * page's, and says what became of each. From this level on it does.
 */
export const WAITING_EDITS_GM_LEVEL = 21;

/** The largest queue and its writes together, as the UTF-8 bytes of their JSON. */
export const MAX_WAITING_BYTES = 1_000_000;
/** The most writes that wait for one player. */
export const MAX_WAITING_WRITES = 1_000;
/** The highest number a write of a queue is given (`WaitingWrite.id`). */
export const MAX_WAITING_ID = Number.MAX_SAFE_INTEGER;

/**
 * An edit made ready for the GM's Atlas. `id`: its number in the player's queue, above that of every write
 * before it, whichever device made it. `edit`: a player's book message with its stamp (`WriteStamp`).
 * `needs`: writes before it that it was made on. Where one of them is not `taken`, this one is not made
 * either, and is settled as `both` with it.
 */
export interface WaitingWrite {
  readonly id: number;
  readonly edit: Readonly<Record<string, unknown>> & WriteStamp;
  readonly needs?: readonly number[];
}

/** What became of a write, for good. */
export interface SettledWrite {
  readonly id: number;
  readonly outcome: WriteOutcome;
}

/** The body of `POST /api/tables/<code>/waiting`: a key that reads the player's book. `have`: the `rev` the page holds. */
export interface ReadWaitingRequest {
  readonly key: string;
  readonly have?: number;
}

/**
 * What waits for one player. `rev` changes with everything here, and is 0 where nothing was ever kept.
 * `lastId`: the highest number a write had so far. `handed`: the writes the GM's Atlas was given and has
 * not settled, by number: they stay as they are until it does. `settled`: what became of writes since the
 * queue was last saved. `queue`: the page's own, null where there is none; left out where `have` is `rev`.
 *
 * A page works on the queue only over a book of the GM's that holds all that was settled, else it would
 * have to guess it. `made`: the highest number the GM's Atlas settled, 0 for none: a whole book it sends
 * holds that where its own `made` is as high. `bookAt`: the `savedAt` from which a saved book does; null
 * while none such was saved.
 */
export interface WaitingAnswer {
  readonly rev: number;
  readonly lastId: number;
  readonly handed: readonly number[];
  readonly settled: readonly SettledWrite[];
  readonly made: number;
  readonly bookAt: number | null;
  readonly queue?: unknown;
}

/**
 * The body of `POST /api/tables/<code>/waiting/save`: the queue in the place of the one at `rev`, and only
 * of that one (else 409 with the `WaitingAnswer` of now, its queue in it). `writes`: all that the GM's
 * Atlas was not handed yet, in their order, each with a number above `lastId`; they take the place of those
 * kept so far. What was handed stays beside them. `settled` begins anew: this queue was made over it.
 */
export interface SaveWaitingRequest {
  readonly key: string;
  readonly rev: number;
  readonly queue: unknown;
  readonly writes: readonly WaitingWrite[];
}

/** The answer to a `SaveWaitingRequest` that was taken. */
export interface SavedWaiting {
  readonly rev: number;
}

/** The body of `POST /api/tables/<code>/waiting/collect`. `table`: as in `SaveBookRequest`, the running table that takes them. */
export interface CollectWaitingRequest {
  readonly table: string;
}

/** What waits for one player as the GM's Atlas is handed it: first what it was handed before and has not settled, then the rest, by number. */
export interface CollectedPlayer {
  readonly player: string;
  readonly writes: readonly WaitingWrite[];
}

/**
 * The answer to a `CollectWaitingRequest`. `more`: other players' writes did not fit and are to be collected
 * once these are settled. `made`: by player, the highest number settled so far (`WaitingAnswer.made`), left out
 * for none: whatever its books hold now, the GM's Atlas goes on from there.
 */
export interface CollectedWaiting {
  readonly players: readonly CollectedPlayer[];
  readonly made: Readonly<Record<string, number>>;
  readonly more?: true;
}

/** The body of `POST /api/tables/<code>/waiting/settle`: what became of writes the GM's Atlas was handed, sent once what they changed is on its disk. */
export interface SettleWaitingRequest {
  readonly table: string;
  readonly player: string;
  readonly settled: readonly SettledWrite[];
}

const OUTCOMES: readonly unknown[] = ['taken', 'refused', 'both'];
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isWriteId = (value: unknown): value is number => isCount(value) && value > 0;

/** Every entry of a list read by `read`, or null where the list or one of them does not read, or there are more than `max`. */
function listOf<T>(value: unknown, read: (entry: unknown) => T | null, max = MAX_WAITING_WRITES): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const entries = value.map(read);
  return entries.every((entry): entry is Awaited<T> & T => entry !== null) ? entries : null;
}

const rises = (ids: readonly number[]): boolean => ids.every((id, at) => at === 0 || id > (ids[at - 1] ?? 0));

function waitingWrite(value: unknown): WaitingWrite | null {
  if (!isRecord(value) || !isWriteId(value.id) || !isRecord(value.edit) || typeof value.edit.t !== 'string') return null;
  const stamp = writeStamp(value.edit);
  const { id } = value;
  const needs = value.needs === undefined ? [] : listOf(value.needs, (need) => (isWriteId(need) && need < id ? need : null));
  return stamp === null || needs === null ? null : { id, edit: { ...value.edit, ...stamp }, ...(needs.length > 0 && { needs }) };
}

function settledWrite(value: unknown): SettledWrite | null {
  return isRecord(value) && isWriteId(value.id) && OUTCOMES.includes(value.outcome) ? { id: value.id, outcome: value.outcome as WriteOutcome } : null;
}

/** Writes with numbers that rise; null for anything else. */
function writesOf(value: unknown): WaitingWrite[] | null {
  const writes = listOf(value, waitingWrite);
  return writes !== null && rises(writes.map(({ id }) => id)) ? writes : null;
}

const isKey = (value: unknown): value is string => typeof value === 'string' && SECRET_PATTERN.test(value);
const HASH = /^[0-9a-f]{64}$/;
const isTable = (value: unknown): value is string => typeof value === 'string' && HASH.test(value);

export function parseReadWaiting(value: unknown): ReadWaitingRequest | null {
  if (!isRecord(value) || !isKey(value.key) || (value.have !== undefined && !isCount(value.have))) return null;
  return { key: value.key, ...(value.have !== undefined && { have: value.have }) };
}

export function parseSaveWaiting(value: unknown): SaveWaitingRequest | null {
  if (!isRecord(value) || !isKey(value.key) || !isCount(value.rev) || !('queue' in value)) return null;
  const writes = writesOf(value.writes);
  return writes === null ? null : { key: value.key, rev: value.rev, queue: value.queue, writes };
}

export function parseCollectWaiting(value: unknown): CollectWaitingRequest | null {
  return isRecord(value) && isTable(value.table) ? { table: value.table } : null;
}

export function parseSettleWaiting(value: unknown): SettleWaitingRequest | null {
  if (!isRecord(value) || !isTable(value.table) || typeof value.player !== 'string' || !PLAYER_ID_PATTERN.test(value.player)) return null;
  const settled = listOf(value.settled, settledWrite);
  return settled === null ? null : { table: value.table, player: value.player, settled };
}

/** The relay's answer as the page reads it; null for anything malformed. The queue is the page's own to read. */
export function parseWaitingAnswer(value: unknown): WaitingAnswer | null {
  if (!isRecord(value) || !isCount(value.rev) || !isCount(value.lastId)) return null;
  const handed = listOf(value.handed, (id) => (isWriteId(id) ? id : null));
  const settled = listOf(value.settled, settledWrite, Infinity);
  if (handed === null || settled === null || !rises(handed) || !isCount(value.made) || !(value.bookAt === null || isCount(value.bookAt))) return null;
  return { rev: value.rev, lastId: value.lastId, handed, settled, made: value.made, bookAt: value.bookAt, ...('queue' in value && { queue: value.queue }) };
}

/** What was collected as the GM's Atlas reads it: a player whose writes do not read is left out, and stays to be collected. */
export function parseCollectedWaiting(value: unknown): CollectedWaiting | null {
  if (!isRecord(value) || !Array.isArray(value.players)) return null;
  const players = value.players.flatMap((entry: unknown): CollectedPlayer[] => {
    const writes = isRecord(entry) && typeof entry.player === 'string' && PLAYER_ID_PATTERN.test(entry.player) ? writesOf(entry.writes) : null;
    return writes === null ? [] : [{ player: (entry as { player: string }).player, writes }];
  });
  const made = Object.fromEntries(Object.entries(isRecord(value.made) ? value.made : {}).filter((entry): entry is [string, number] => PLAYER_ID_PATTERN.test(entry[0]) && isWriteId(entry[1])));
  return { players, made, ...(value.more === true && { more: true as const }) };
}
