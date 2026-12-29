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
 * A player's list. `rev` changes with everything here, and is 0 where nothing was ever added. `savedAt`: when the
 * saved book beside it was saved. `floor`: the `taken` of the book by which writes were last forgotten: a book
 * that lacks any of it may lack them too, unless it is the saved one itself. `writes`: left out where `have` is `rev`.
 */
export interface PlayerList {
  readonly rev: number;
  readonly savedAt: number;
  readonly floor: TakenWrites;
  readonly writes?: readonly ListedWrite[];
}

/** What a page at the table is told as its player's list goes from `was` to `rev`: writes added, places that went, and what became of others. A page that holds another `rev` than `was` reads the list. */
export interface ListChange {
  readonly was: number;
  readonly rev: number;
  readonly added?: readonly ListedWrite[];
  readonly dropped?: readonly number[];
  readonly settled?: readonly SettledPlace[];
}

export interface SettledPlace extends Pick<ListedWrite, 'seq' | 'told'> {
  readonly state: WriteState;
}

/** A write as the GM's Atlas is handed it. */
export type HandedWrite = Pick<ListedWrite, 'seq' | 'edit' | 'needs'>;

/** Writes the GM's Atlas is handed as they went in. `after`: the last place given before them; one that does not know that place collects instead. */
export interface PushedWrites {
  readonly player: string;
  readonly after: number;
  readonly writes: readonly HandedWrite[];
}

/** What the relay says of a player's list to those at the table, among its frames (`RelayFrame`). */
export type WaitingFrame =
  /** To the GM: writes, handed out as they went in; without `pushed`, there is something to collect. */
  | { readonly v: 1; readonly t: 'waiting-writes'; readonly pushed?: PushedWrites }
  /** To the player's own page, before the GM hears of it: their list changed; without `change`, it is to be read. */
  | { readonly v: 1; readonly t: 'waiting-list'; readonly change?: ListChange };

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

function settledPlace(value: unknown): SettledPlace | null {
  if (!isRecord(value) || !isCount(value.seq) || !STATES.includes(value.state)) return null;
  const told = value.told === undefined ? undefined : stampName(value.told);
  return told === null ? null : { seq: value.seq, state: value.state as WriteState, ...(told !== undefined && { told }) };
}

function listedWrite(value: unknown): ListedWrite | null {
  const [write, place] = [newWrite(value), settledPlace(value)];
  return write === null || place === null ? null : { ...write, ...place };
}

const rises = (places: readonly { readonly seq: number }[]): boolean => places.every(({ seq }, at) => at === 0 || seq > (places[at - 1]?.seq ?? 0));

/** Writes in the order of their places; null for anything else. */
export function inOrder<T extends { readonly seq: number }>(value: unknown, read: (entry: unknown) => T | null): T[] | null {
  const writes = listOf(value, read);
  return writes !== null && rises(writes) ? writes : null;
}

/** A list as the page reads it; null for anything malformed. */
export function parsePlayerList(value: unknown): PlayerList | null {
  if (!isRecord(value) || !isCount(value.rev) || !isCount(value.savedAt)) return null;
  const writes = value.writes === undefined ? undefined : inOrder(value.writes, listedWrite);
  return writes === null ? null : { rev: value.rev, savedAt: value.savedAt, floor: parseTakenWrites(value.floor), ...(writes !== undefined && { writes }) };
}

function listChange(value: unknown): ListChange | null {
  if (!isRecord(value) || !isCount(value.was) || !isCount(value.rev)) return null;
  const [added, dropped, settled] = [inOrder(value.added ?? [], listedWrite), listOf(value.dropped ?? [], count), listOf(value.settled ?? [], settledPlace)];
  return added === null || dropped === null || settled === null ? null : { was: value.was, rev: value.rev, added, dropped, settled };
}

function pushedWrites(value: unknown): PushedWrites | null {
  if (!isRecord(value) || !isPlayer(value.player) || !isCount(value.after)) return null;
  const writes = inOrder(value.writes, handedWrite);
  return writes === null ? null : { player: value.player, after: value.after, writes };
}

/** Such a frame as read: one whose writes or change do not read says only that there is something to collect, or to read. */
export function waitingFrame(t: WaitingFrame['t'], value: Readonly<Record<string, unknown>>): WaitingFrame {
  if (t === 'waiting-writes') {
    const pushed = pushedWrites(value.pushed);
    return { v: 1, t, ...(pushed !== null && { pushed }) };
  }
  const change = listChange(value.change);
  return { v: 1, t, ...(change !== null && { change }) };
}
