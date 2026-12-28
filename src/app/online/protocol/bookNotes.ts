import { isBookId, isBookTime } from './bookItems.ts';
import { parseBookPin, type BookPin } from './bookMap.ts';
import { bookLine, bookText, MAX_BOOK_TITLE } from './bookText.ts';
import { isRecord } from './shape.ts';
import { PLAYER_ID_PATTERN, playerName } from './identity.ts';
import { MAX_CAMPAIGN_PLAYERS } from './seat.ts';
import { parseWritingShare, type WritingShare } from './writingShare.ts';

/** What a player's book holds at most. */
export const MAX_BOOK_NOTES = 60;
/** The longest texts of a book, in characters. A note's body is as long as one player frame carries. */
export const MAX_NOTE_BODY = 2000;
export const MAX_NOTE_FOLDER = 40;
/** What the players' page is sent at most of what others shared: the newest notes, and pins. */
export const MAX_SHARED_WRITINGS = 240;
/**
 * From this GM level on notes lie in folders and in the player's order, notes and pins may be shared,
 * and a stamped write is answered (`BookTaken`). A GM below it reads a note as its text alone.
 */
export const NOTES_GM_LEVEL = 20;

/** A note as its player writes it; shown as text only. A note written on a quest names it, and is not among the free notes. */
export interface BookNoteDraft {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly quest?: string;
}

/**
 * A note as the GM keeps it: `at` is the GM's clock when its text was last written. Where it is filed
 * and whom it is shared with is written apart from the text (`FilingMessage`), so an older page that
 * writes the text changes neither.
 */
export interface BookNote extends BookNoteDraft {
  readonly at: number;
  /** The folder it lies in; none lies loose. A folder is there while a note lies in it. */
  readonly folder?: string;
  /** Its place in the player's own order; a note without one stands after those with one. */
  readonly place?: number;
  readonly shared?: WritingShare;
}

/** What a player does with a note or pin beside its text: files it, puts all in an order, or shares one (null: with nobody). */
export type FilingMessage =
  | { readonly t: 'book-note-file'; readonly id: string; readonly folder: string | null }
  | { readonly t: 'book-note-order'; readonly ids: readonly string[] }
  | { readonly t: 'book-share'; readonly kind: 'note' | 'pin'; readonly id: string; readonly with: WritingShare | null };

/** Whose a shared note or pin is: the relay's id of its player, and their name. */
export interface WritingAuthor {
  readonly who: string;
  readonly by: string;
}

/** What tells what one player shares from everything of the others: an id is its author's alone. */
export const othersKey = ({ who, id }: WritingAuthor & { readonly id: string }): string => `${who}:${id}`;

/** Another player's note, shared with the reader. `at` as the author's book has it. */
export interface OthersNote extends WritingAuthor {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly at: number;
}

/** Another player's pin on the world map, shared with the reader; only on a map the reader's book holds. */
export type OthersPin = Omit<BookPin, 'shared'> & WritingAuthor;

/** Another player of the campaign, whom a note or pin may be shared with. */
export interface OtherPlayer {
  readonly id: string;
  readonly name: string;
}

/**
 * Sent to a page that reads it (`book-parts` with `shared`): what the other players share with its player, whole,
 * whenever it changed, and nothing of whom else they share it with. From `WRITING_READERS_GM_LEVEL` on with the
 * campaign's other players, there or not (`players`); a GM before it names none.
 */
export interface BookSharedMessage {
  readonly t: 'book-shared';
  readonly notes: readonly OthersNote[];
  readonly pins: readonly OthersPin[];
  readonly players?: readonly OtherPlayer[];
}

const FILING: readonly unknown[] = ['book-note-file', 'book-note-order', 'book-share'];
export const isFilingType = (t: unknown): t is FilingMessage['t'] => FILING.includes(t);

/** A note as its player sent it, cleaned; a title may be empty. */
export function parseBookNoteDraft(value: unknown): BookNoteDraft | null {
  if (!isRecord(value) || !isBookId(value.id)) return null;
  const title = bookLine(value.title, MAX_BOOK_TITLE, true);
  const body = bookText(value.body, MAX_NOTE_BODY);
  if (title === null || body === null || (value.quest !== undefined && value.quest !== null && !isBookId(value.quest))) return null;
  return isBookId(value.quest) ? { id: value.id, title, body, quest: value.quest } : { id: value.id, title, body };
}

const isPlace = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 1_000_000;

/** A note as the GM keeps it; a folder, place or share that does not read is none. */
export function parseBookNote(value: unknown): BookNote | null {
  const draft = parseBookNoteDraft(value);
  if (draft === null || !isRecord(value) || !isBookTime(value.at)) return null;
  const folder = value.folder === undefined ? null : bookLine(value.folder, MAX_NOTE_FOLDER);
  const shared = parseWritingShare(value.shared);
  return { ...draft, at: value.at, ...(folder !== null && { folder }), ...(isPlace(value.place) && { place: value.place }), ...(shared != null && { shared }) };
}

/** What a player filed, put in order or shared as the GM reads it, or null for anything malformed. */
export function parseFiling(value: Record<string, unknown>): FilingMessage | null {
  if (value.t === 'book-note-order') {
    const { ids } = value;
    if (!Array.isArray(ids) || ids.length > MAX_BOOK_NOTES || !ids.every(isBookId) || new Set(ids).size !== ids.length) return null;
    return { t: 'book-note-order', ids };
  }
  if (!isBookId(value.id)) return null;
  if (value.t === 'book-note-file') {
    const folder = value.folder === null ? null : bookLine(value.folder, MAX_NOTE_FOLDER);
    return folder === null && value.folder !== null ? null : { t: 'book-note-file', id: value.id, folder };
  }
  const { kind } = value;
  const share = parseWritingShare(value.with);
  if (value.t !== 'book-share' || (kind !== 'note' && kind !== 'pin') || share === undefined) return null;
  return { t: 'book-share', kind, id: value.id, with: share };
}

function authorOf(value: unknown): WritingAuthor | null {
  if (!isRecord(value) || typeof value.who !== 'string' || value.who === '' || value.who.length > 64) return null;
  const by = bookLine(value.by, MAX_BOOK_TITLE);
  return by === null ? null : { who: value.who, by };
}

function parseOthersNote(value: unknown): OthersNote | null {
  const author = authorOf(value);
  const note = parseBookNote(value);
  return author === null || note === null ? null : { ...author, id: note.id, title: note.title, body: note.body, at: note.at };
}

function parseOthersPin(value: unknown): OthersPin | null {
  const author = authorOf(value);
  const pin = parseBookPin(value);
  if (author === null || pin === null) return null;
  const { id, map, x, y, kind, title, body } = pin;
  return { ...author, id, ...(map !== undefined && { map }), x, y, kind, title, body };
}

/** Entries the page can read, each of an author once, one it cannot left out: what one player sends must never cost the others' the rest. */
function readable<T extends WritingAuthor & { readonly id: string }>(value: unknown, parse: (entry: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length > MAX_SHARED_WRITINGS) return null;
  const read = new Map<string, T>();
  for (const entry of value.flatMap((each) => parse(each) ?? [])) if (!read.has(othersKey(entry))) read.set(othersKey(entry), entry);
  return [...read.values()];
}

/** The players a GM names, each once, one that does not read left out; undefined where it names none. */
function parsePlayers(value: unknown): OtherPlayer[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const players = new Map<string, OtherPlayer>();
  for (const entry of value.slice(0, MAX_CAMPAIGN_PLAYERS)) {
    const name = isRecord(entry) ? playerName(entry.name) : null;
    if (name !== null && isRecord(entry) && typeof entry.id === 'string' && PLAYER_ID_PATTERN.test(entry.id) && !players.has(entry.id)) players.set(entry.id, { id: entry.id, name });
  }
  return [...players.values()];
}

/** What the others share as the page reads it, or null for anything malformed. */
export function parseBookShared(value: Record<string, unknown>): BookSharedMessage | null {
  const notes = readable(value.notes, parseOthersNote);
  const pins = readable(value.pins, parseOthersPin);
  const players = parsePlayers(value.players);
  return value.t !== 'book-shared' || notes === null || pins === null ? null : { t: 'book-shared', notes, pins, ...(players !== undefined && { players }) };
}
