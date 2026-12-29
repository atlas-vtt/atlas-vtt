import { GM_AUTHOR, isRecord, MAX_LOG_ENTRIES, MAX_PLAYERS, parseLogEntry, PLAYER_ID_PATTERN, quoting, type LogEntry, type RestChange, type RestEntry, type SharedRoll } from '../../protocol/index.ts';
import type { TokenEntity } from '../../../types';
import type { PinFind } from '../pins/FoundPins.ts';
import type { DiceRollResult } from '../../../types/diceTypes';
import { unnamedRoll } from '../../../tools/unnamedRoll';

/** The longest token name and artwork path the GM's log keeps with a roll. */
const MAX_FACE_TEXT = 1000;

/** The token a roll was made for, as the GM's own log names it: its name and its artwork in the vault. */
export interface RollFace {
  readonly name: string;
  readonly image: string | null;
}

/** The token Atlas made a roll for, as the roll names it: its name, and the artwork the roll or the token on the map has. */
export function rollFaceOf(source: DiceRollResult['source'], tokens: Readonly<Record<string, TokenEntity>>): { readonly face?: RollFace } {
  const name = source?.tokenName;
  if (source === undefined || name === undefined || name === '') return {};
  const image = source.tokenImagePath ?? (source.tokenId === undefined ? undefined : tokens[source.tokenId]?.imagePath);
  return { face: { name: name.slice(0, MAX_FACE_TEXT), image: image === undefined || image === '' || image.length > MAX_FACE_TEXT ? null : image } };
}

/** The readable pin a found note's entry was found at: the map, the pin's id there and the link the entry follows (the pin's, as the GM last pointed it). */
export interface FoundPin {
  readonly map: string;
  readonly pin: string;
  readonly link: string;
}

/**
 * An entry as the GM keeps it: what players are sent, and beside it what only the GM's log has.
 * `hidden`: players never get the entry (a GM's roll they are not shown). `face`: the roll's token.
 * `speakerArt`: the vault path of the speaking token's artwork, which its viewers may be sent.
 * `imageFile`: the vault path of an image the GM showed, which players may be sent while it is logged.
 * `pin`: the readable pin a found note was found at.
 * `restPlayers`: the players of a rest's character, who alone are sent all it changed.
 * `changePlayers`: beside each change of a rest, the players of the other character it was made to
 * (an action taken for them), who are sent that change; none for a change to the character resting.
 * `namedFor`: the players whose picture shows a roll's token, who alone are sent it named (`unnamedRoll` for the rest).
 */
export type GmLogEntry = LogEntry & {
  readonly hidden?: true;
  readonly face?: RollFace;
  readonly speakerArt?: string;
  readonly imageFile?: string;
  readonly pin?: FoundPin;
  readonly restPlayers?: readonly string[];
  readonly changePlayers?: readonly (readonly string[])[];
  readonly namedFor?: readonly string[];
};

/** The line of a readable pin's note a player found, as the GM keeps it. */
export type FoundLogEntry = Extract<GmLogEntry, { readonly kind: 'found' }>;

/** A roll of the log, as the GM keeps it. */
export type RollLogEntry = Extract<GmLogEntry, { readonly kind: 'roll' }>;

/**
 * Whether a roll was logged as players were told it, its statblock's ability left out and no token named, as
 * an older Atlas logged a roll of a creature no player saw, the labels of its statblock kept: `unnamedRoll` holds for those too.
 */
export function loggedUnnamed(entry: RollLogEntry): boolean {
  return entry.token === null && entry.roll.source?.type === 'statblock' && entry.roll.source.abilityName === undefined;
}

/** Whether some player is told a roll of the log without what its statblock named, or was. */
export const withheldFromSome = (entry: RollLogEntry): boolean => entry.namedFor !== undefined || loggedUnnamed(entry);

/** A roll of the log as every player may be told it: without what its statblock named where some player is not told that. */
export function rollForAll(entry: RollLogEntry): SharedRoll {
  return withheldFromSome(entry) ? unnamedRoll(entry.roll) : entry.roll;
}

/** The token the GM's log names for an entry, when it holds one. */
export function faceOf(entry: LogEntry): RollFace | undefined {
  return (entry as GmLogEntry).face;
}

/** An entry as players are sent it: without what only the GM's log has. */
export function sharedEntry(entry: GmLogEntry): LogEntry {
  const { hidden: _hidden, face: _face, speakerArt: _art, imageFile: _file, pin: _pin, restPlayers: _players, changePlayers: _changePlayers, namedFor: _namedFor, ...shared } = entry;
  return shared;
}

/** Whether an entry goes to everyone alike: no whisper, no post to some, no private roll, no roll whose token only some players see, no rest (whose changes only its character's players see), nothing only the GM has. */
export function isOpen(entry: GmLogEntry): boolean {
  return entry.hidden !== true && entry.kind !== 'rest' && entry.namedFor === undefined && !('to' in entry && entry.to !== undefined);
}

/** Whether `viewer` is shown what a rest changed: the GM, and the players of the character who rested. */
function seesRestChanges(entry: GmLogEntry, viewer: string): boolean {
  return viewer === GM_AUTHOR || (entry.restPlayers?.includes(viewer) ?? false);
}

/** Who sees an entry whole: its author and its audience; everyone where it has none. */
export function seesWhole(entry: LogEntry, viewer: string): boolean {
  if (!('to' in entry) || entry.to === undefined) return true;
  // A blind roll's author learns only that they rolled.
  const author = entry.kind !== 'roll' || entry.mode !== 'blind' ? entry.who === viewer : false;
  return author || entry.to.includes(viewer);
}

/** The changes of a rest made to another character whose player `viewer` is, in order. */
function changesFor(entry: GmLogEntry, changes: RestEntry['changes'], viewer: string): RestChange[] {
  return (changes ?? []).filter((_change, index) => entry.changePlayers?.[index]?.includes(viewer) ?? false);
}

/**
 * An entry as one viewer is sent it (`'gm'` or a player's id): whole, a line that a roll was made
 * in private, a roll without its token to a player whose picture does not show it (`namedFor`), a rest
 * without what it changed (to anyone but its character's players: a player of a character an action was
 * taken for gets the changes made to that character alone), or nothing (a whisper or a post to others, a GM's roll
 * players are not shown).
 */
export function viewOf(entry: GmLogEntry, viewer: string): LogEntry | null {
  const view = wholeViewOf(entry, viewer);
  if (view?.kind !== 'roll' || entry.namedFor === undefined || viewer === GM_AUTHOR || entry.namedFor.includes(viewer)) return view;
  return { ...view, token: null, roll: unnamedRoll(view.roll) };
}

/** An entry as one viewer is sent it, by its audience alone (`viewOf`). */
function wholeViewOf(entry: GmLogEntry, viewer: string): LogEntry | null {
  if (entry.hidden === true) return viewer === GM_AUTHOR ? sharedEntry(entry) : null;
  const shared = sharedEntry(entry);
  if (shared.kind === 'rest' && !seesRestChanges(entry, viewer)) {
    const { changes, skipped: _skipped, ...title } = shared;
    // Their character's changes without the rolls, which carry the resting character's numbers
    const theirs = changesFor(entry, changes, viewer).map(({ roll: _roll, ...change }) => change);
    return theirs.length > 0 ? { ...title, changes: theirs } : title;
  }
  if (seesWhole(entry, viewer)) return shared;
  if (entry.kind !== 'roll' || entry.mode === undefined) return null;
  // Who spoke is no part of the line: a hidden NPC would be named by it.
  const { id, at, who, name, mode } = entry;
  return { id, at, who, name, kind: 'secret', mode };
}

const encoder = new TextEncoder();

/** The newest entries whose JSON fits `bytes` together, oldest first. */
export function entriesWithin<Entry extends LogEntry>(entries: readonly Entry[], bytes: number): Entry[] {
  let left = bytes;
  let from = entries.length;
  while (from > 0) {
    left -= encoder.encode(JSON.stringify(entries[from - 1])).length + 1;
    if (left < 0) break;
    from -= 1;
  }
  return entries.slice(from);
}

function readFace(value: unknown): RollFace | undefined {
  if (!isRecord(value) || typeof value.name !== 'string' || value.name === '' || value.name.length > MAX_FACE_TEXT) return undefined;
  const image = typeof value.image === 'string' && value.image !== '' && value.image.length <= MAX_FACE_TEXT ? value.image : null;
  return { name: value.name, image };
}

/** Beside each change of a rest, the players of the character it was made to, as kept with the entry; undefined where they do not fit its changes. */
function readChangePlayers(value: unknown, entry: LogEntry): string[][] | undefined {
  if (entry.kind !== 'rest' || !Array.isArray(value) || value.length !== (entry.changes?.length ?? 0)) return undefined;
  return value.map((players) => readPlayerIds(players) ?? []);
}

/** Players' ids as kept with an entry, each once; undefined where none reads. */
function readPlayerIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids = [...new Set(value.filter((id): id is string => typeof id === 'string' && PLAYER_ID_PATTERN.test(id)))].slice(0, MAX_PLAYERS);
  return ids.length > 0 ? ids : undefined;
}

/** What a post to some is kept as. An Atlas before level 21 reads no `to` of a post and would show it to everyone: this kind it leaves out. */
const POST_TO_SOME = 'post-to';

type PostLogEntry = Extract<GmLogEntry, { readonly kind: 'post' }>;
/** An entry as kept with a table. */
export type KeptEntry = GmLogEntry | (Omit<PostLogEntry, 'kind'> & { readonly kind: typeof POST_TO_SOME });

/** An entry as it is kept, and as it is read again (`postToSome`). */
export const keptEntry = (entry: GmLogEntry): KeptEntry => (entry.kind === 'post' && entry.to !== undefined ? { ...entry, kind: POST_TO_SOME } : entry);

/** What is kept as a post to some as the post it is; null for one that names nobody. */
const postToSome = (value: unknown): unknown => (isRecord(value) && value.kind === POST_TO_SOME ? (value.to === undefined ? null : { ...value, kind: 'post' }) : value);

/** The log as kept with a table: its entries, the players it counts as there (a line said they joined, none yet that they left), and the readable pins found (`FoundPins`), which an older Atlas neither knows nor keeps. */
export interface SavedLog {
  readonly entries: readonly KeptEntry[];
  readonly present: readonly string[];
  readonly found?: readonly PinFind[];
}

/** The log as kept with a table, each part checked; what cannot be read is left out. */
export function readSavedLog(saved: unknown): { entries: GmLogEntry[]; present: string[] } {
  if (!isRecord(saved)) return { entries: [], present: [] };
  const present = Array.isArray(saved.present) ? saved.present.filter((id): id is string => typeof id === 'string' && PLAYER_ID_PATTERN.test(id)) : [];
  return { entries: readLogEntries(saved.entries), present: [...new Set(present)].slice(0, MAX_PLAYERS * 4) };
}

/** Entries as kept with a table, each checked as a client checks it; what cannot be read is left out. */
function readLogEntries(saved: unknown): GmLogEntry[] {
  if (!Array.isArray(saved)) return [];
  const entries: GmLogEntry[] = [];
  // Twice the log's size: the shared entries and those only the GM has are counted apart.
  for (const value of saved.slice(-2 * MAX_LOG_ENTRIES)) {
    const entry = parseLogEntry(postToSome(value));
    if (entry === null || !isRecord(value)) continue;
    const face = entry.kind === 'roll' ? readFace(value.face) : undefined;
    const speakerArt = vaultPath(value.speakerArt);
    const imageFile = entry.kind === 'image' ? vaultPath(value.imageFile) : undefined;
    const pin = entry.kind === 'found' ? readFoundPin(value.pin) : undefined;
    const restPlayers = entry.kind === 'rest' ? readPlayerIds(value.restPlayers) : undefined;
    const changePlayers = readChangePlayers(value.changePlayers, entry);
    // A roll kept as named to some players is never read as named to all.
    const namedFor = entry.kind === 'roll' && Array.isArray(value.namedFor) ? readPlayerIds(value.namedFor) ?? [] : undefined;
    entries.push({
      ...entry,
      ...(value.hidden === true && { hidden: true as const }),
      ...(face !== undefined && { face }),
      ...(speakerArt !== undefined && { speakerArt }),
      ...(imageFile !== undefined && { imageFile }),
      ...(pin !== undefined && { pin }),
      ...(restPlayers !== undefined && { restPlayers }),
      ...(changePlayers !== undefined && { changePlayers }),
      ...(namedFor !== undefined && { namedFor }),
    });
  }
  return entries;
}

/** The vault path of a speaker's artwork the entries show, by its hash. */
export function speakerArtIn(entries: readonly GmLogEntry[], hash: string): string | undefined {
  return entries.find((entry) => entry.speakerArt !== undefined && 'speaker' in entry && entry.speaker?.art?.hash === hash)?.speakerArt;
}

/** The vault path of an image the GM showed that the entries hold, by its hash. */
export function imageFileIn(entries: readonly GmLogEntry[], hash: string): string | undefined {
  return entries.find((entry) => entry.kind === 'image' && entry.image.hash === hash && entry.imageFile !== undefined)?.imageFile;
}

/** A vault path as kept with an entry, or undefined. */
function vaultPath(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' && value.length <= MAX_FACE_TEXT ? value : undefined;
}

/** The entries that take reactions: what was said, rolled, shown, handed out, rested or found. */
export type ReactableEntry = Extract<LogEntry, { readonly kind: 'chat' | 'roll' | 'image' | 'loot' | 'rest' | 'found' | 'post' }>;

/** Whether an entry takes reactions: what was said, rolled, shown, handed out, rested or found. */
export function takesReactions(entry: LogEntry): entry is ReactableEntry {
  return entry.kind === 'chat' || entry.kind === 'roll' || entry.kind === 'image' || entry.kind === 'loot' || entry.kind === 'rest' || entry.kind === 'found' || entry.kind === 'post';
}

/** Whether the GM may delete an entry: a chat message, an image shown, an item handed out, a rest, a post, a note found. */
export const isRemovable = (entry: LogEntry): boolean => entry.kind === 'chat' || entry.kind === 'image' || entry.kind === 'loot' || entry.kind === 'rest' || entry.kind === 'found' || entry.kind === 'post';

/** A readable pin as kept with a found note's entry, or undefined. */
function readFoundPin(value: unknown): FoundPin | undefined {
  if (!isRecord(value)) return undefined;
  const [map, pin, link] = [vaultPath(value.map), vaultPath(value.pin), vaultPath(value.link)];
  return map === undefined || pin === undefined || link === undefined ? undefined : { map, pin, link };
}

/**
 * The answers to the entry `id` quote its new text, or nothing once it was deleted (null). Players
 * are told nothing more: their pages do the same by the same rule (`quoting`), so a message with
 * many answers costs one frame to change, not one for each. An answer to a whisper is a whisper to
 * the same people, so the quote reaches only those who were shown what it quotes.
 */
export function requoted(list: readonly GmLogEntry[], id: string, text: string | null): GmLogEntry[] {
  return list.map((other) => (other.kind === 'chat' && other.reply?.id === id ? { ...other, reply: quoting(other.reply, text) } : other));
}
