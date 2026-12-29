import { isWriter, MAX_WRITE_NUMBER, parseTakenWrites, writeStamp, type TakenWrites, type WriteOutcome, type WriteStamp } from './bookTaken.ts';
import { PLAYER_ID_PATTERN } from './identity.ts';
import { isRecord } from './shape.ts';

/**
 * What a player changes in their book is a list of writes on the relay, beside their saved book. Each of
 * their browsers only adds its own; the relay gives them their order and reads nothing of them; the GM's
 * Atlas makes them in that order, whether the player is there or not, each only on what it was made on
 * (`WriteStamp.on`), and says what became of it. From this level on it does. A write is known by its stamp
 * (`by`, `n`) and nothing else, and every book says which it holds (`TakenWrites`, `holdsWrite`).
 */
export const WAITING_EDITS_GM_LEVEL = 22;

/** The most a list takes, as the UTF-8 bytes of its writes' JSON. */
export const MAX_WAITING_BYTES = 1_000_000;
/** The most writes of a list. */
export const MAX_WAITING_WRITES = 1_000;
/** The most writes that go to the GM's Atlas, or a page, in one frame, as the UTF-8 bytes of their JSON; more are collected, or read. */
export const MAX_PUSHED_BYTES = 256 * 1024;

/** What tells a write from every other of its player. */
export type StampName = Pick<WriteStamp, 'by' | 'n'>;

/** An edit for the GM's Atlas: a player's book message with its stamp. */
export type StampedEdit = Readonly<Record<string, unknown>> & WriteStamp & { readonly t: string };

/**
 * A write as a page adds it. `needs`: earlier writes it cannot do without: what it is made on or about, or
 * the copy of a text it writes over. Where one of them was not taken, this one is not made and fails with
 * it. `page`: the page's own word on it, for whichever device of the player looks at it again.
 */
export interface NewWrite {
  readonly edit: StampedEdit;
  readonly needs?: readonly StampName[];
  readonly page: unknown;
}

/** `open`: the GM's Atlas was not handed it; `handed`: it was, and it stays as it is until settled; else what became of it. */
export type WriteState = 'open' | 'handed' | WriteOutcome;

/**
 * A write as the list holds it. `seq`: its place, above every one given before. `told`: on one that failed, the
 * write the GM's Atlas said it of: itself, or the one it needed. A `taken` one stays until a saved book holds it, a
 * failed one until a page drops it.
 */
export interface ListedWrite extends NewWrite {
  readonly seq: number;
  readonly state: WriteState;
  readonly told?: StampName;
}

/** Whether a book that says `taken` holds a write, or what came of it: a browser's writes are made in the order of their numbers. */
export const holdsWrite = (taken: TakenWrites, { by, n }: StampName): boolean => taken.some(([writer, last]) => writer === by && last >= n);

/**
 * A player's list. `rev` changes with everything here, and is 0 where nothing was ever added. `since`: when the list
 * was begun, by the relay's clock, anew with every book first saved for the player and never the same twice: a list
 * of a later `since` is another, the one before it gone. `savedAt`: when the saved book beside it was saved, the one
 * book it fits while no table is open: writes are forgotten in the same step in which a book that holds them is kept.
 * `floor`: the `taken` of the saved book by which writes were last forgotten, which a live book holds too, or it says
 * nothing of them. `writes`: left out where `have` is `rev`.
 */
export interface PlayerList {
  readonly rev: number;
  readonly since: number;
  readonly savedAt: number;
  readonly floor?: TakenWrites;
  readonly writes?: readonly ListedWrite[];
}

/** A write as the GM's Atlas is handed it. */
export type HandedWrite = Pick<ListedWrite, 'seq' | 'edit' | 'needs'>;

/** Writes the GM's Atlas is handed as they went in, never while an earlier one is still `open`. `after`: the last place given before them; one that does not know that place collects instead. */
export interface PushedWrites {
  readonly player: string;
  readonly after: number;
  readonly writes: readonly HandedWrite[];
}

/** What the relay says of a player's list to those at the table, among its frames (`RelayFrame`). */
export type WaitingFrame =
  /** To the GM: writes, handed out as they went in; without `pushed`, there is something to collect. */
  | { readonly v: 1; readonly t: 'waiting-writes'; readonly pushed?: PushedWrites }
  /** To the player's own page: their list changed and is to be read. */
  | { readonly v: 1; readonly t: 'waiting-list' };

const OUTCOMES: readonly unknown[] = ['taken', 'refused', 'both'];
const STATES: readonly unknown[] = ['open', 'handed', ...OUTCOMES];
export const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
export const isPlayer = (value: unknown): value is string => typeof value === 'string' && PLAYER_ID_PATTERN.test(value);
export const count = (value: unknown): number | null => (isCount(value) ? value : null);

/** Every entry of a list read by `read`, or null where the list or one of them does not read, or there are more than `max`. */
export function listOf<T>(value: unknown, read: (entry: unknown) => T | null, max = MAX_WAITING_WRITES): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const entries = value.map(read);
  return entries.includes(null) ? null : (entries as T[]);
}

function stampName(value: unknown): StampName | null {
  if (!isRecord(value) || !isWriter(value.by) || !isCount(value.n) || value.n === 0 || value.n > MAX_WRITE_NUMBER) return null;
  return { by: value.by, n: value.n };
}

/** The edit and needs of a write; null where either does not read. */
function writeOf(value: unknown): Pick<NewWrite, 'edit' | 'needs'> | null {
  if (!isRecord(value) || !isRecord(value.edit) || typeof value.edit.t !== 'string') return null;
  const stamp = writeStamp(value.edit);
  const needs = value.needs === undefined ? [] : listOf(value.needs, stampName);
  return stamp === null || needs === null ? null : { edit: { ...value.edit, t: value.edit.t, ...stamp }, ...(needs.length > 0 && { needs }) };
}

export function newWrite(value: unknown): NewWrite | null {
  const write = writeOf(value);
  return write === null ? null : { ...write, page: (value as { page?: unknown }).page ?? null };
}

export function handedWrite(value: unknown): HandedWrite | null {
  const write = writeOf(value);
  return write === null || !isRecord(value) || !isCount(value.seq) ? null : { seq: value.seq, ...write };
}

function listedWrite(value: unknown): ListedWrite | null {
  const write = newWrite(value);
  if (write === null || !isRecord(value) || !isCount(value.seq) || !STATES.includes(value.state)) return null;
  const told = value.told === undefined ? undefined : stampName(value.told);
  return told === null ? null : { ...write, seq: value.seq, state: value.state as WriteState, ...(told !== undefined && { told }) };
}

const rises = (places: readonly { readonly seq: number }[]): boolean => places.every(({ seq }, at) => at === 0 || seq > (places[at - 1]?.seq ?? 0));

/** Writes in the order of their places; null for anything else. */
export function inOrder<T extends { readonly seq: number }>(value: unknown, read: (entry: unknown) => T | null): T[] | null {
  const writes = listOf(value, read);
  return writes !== null && rises(writes) ? writes : null;
}

/** A list as the page reads it; null for anything malformed. */
export function parsePlayerList(value: unknown): PlayerList | null {
  if (!isRecord(value) || !isCount(value.rev) || !isCount(value.savedAt) || (value.since !== undefined && !isCount(value.since))) return null;
  const writes = value.writes === undefined ? undefined : inOrder(value.writes, listedWrite);
  const floor = value.floor === undefined ? [] : parseTakenWrites(value.floor);
  return writes === null ? null : { rev: value.rev, since: isCount(value.since) ? value.since : 0, savedAt: value.savedAt, ...(floor.length > 0 && { floor }), ...(writes !== undefined && { writes }) };
}

function pushedWrites(value: unknown): PushedWrites | null {
  if (!isRecord(value) || !isPlayer(value.player) || !isCount(value.after)) return null;
  const writes = inOrder(value.writes, handedWrite);
  return writes === null ? null : { player: value.player, after: value.after, writes };
}

/** Such a frame as read: one whose writes do not read says only that there is something to collect. */
export function waitingFrame(t: WaitingFrame['t'], value: Readonly<Record<string, unknown>>): WaitingFrame {
  if (t === 'waiting-list') return { v: 1, t };
  const pushed = pushedWrites(value.pushed);
  return { v: 1, t, ...(pushed !== null && { pushed }) };
}
