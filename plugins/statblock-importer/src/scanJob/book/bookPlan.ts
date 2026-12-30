import { freeName, MAX_NAME_LENGTH, nameKey, pathIn, safeNoteName } from '../noteNames';
import { statblockName, type StatblockFields } from '../scanJobTypes';
import { fileKey, type BookDraft, type Crop, type DraftArt, type DraftStatblock, type DraftToken, type FileOf, type LibraryToken, type TokenMade, type WrittenFile } from './bookDraft';
import { tokenShown, type ChosenToken } from './chosenTokens';
import { cropKey, vaultKey } from './cropKey';
import { waitingFor, wornToken } from './importList';
import type { InitialsArt } from './initialsArt';
import { drawnTokens, initialsOf, makesInitials, statblockOf } from './statblockTokens';

/**
 * Where a book's save puts everything: a note per statblock waiting for it (`importList`) in the folder; its art and
 * each waiting token, or one drawn for such a statblock, as a token of Atlas's
 * library in the chosen collection, or without one as pictures beside the notes (`art/<note
 * name>.png`, `tokens/<name>.png`), art from the vault staying where it is. A token of the library chosen as art is no
 * second one: the note shows it (`chosenTokens`). In the library a statblock without art
 * gets a token too: the one drawn on the pages for it, else one of its initials. A file an earlier save wrote keeps its path, so saving again writes no
 * second copy; a new name is free in its folder. No save takes away a note or a token: what earlier
 * saves made of a statblock left out of this one, taken out of the book or without art now stays. Only a picture beside
 * a note goes, once the note names another or none. Pure.
 */

export const ART_FOLDER = 'art';
export const TOKEN_FOLDER = 'tokens';
export const PICTURE_EXTENSION = 'png';

/** A picture written beside the notes. */
export interface PlannedPicture {
  readonly place: 'file';
  readonly of: FileOf;
  readonly path: string;
  readonly crop: Crop;
}

/** Art a token is made from. */
export type TokenArt = DraftArt | InitialsArt;

/** A token for Atlas's library: made from its art, named, and linked to its statblock's note. */
export interface PlannedToken {
  readonly place: 'library';
  readonly of: LibraryToken['of'];
  readonly art: TokenArt;
  readonly name: string;
  readonly collectionId: string;
  readonly statblockPath: string | null;
  /** What it is made from (`tokenMade`): a part that differs from a token's record is sent to Atlas. */
  readonly made: TokenMade;
  /** Imported before and asked for by nothing but the note it is to be linked to: gone from Atlas, it stays gone. */
  readonly linkOnly?: true;
  /** The user asked for it again: it is made whole where Atlas has it without its picture. */
  readonly again?: true;
}

/** A picture of the vault a note names as its art, where it is. */
export interface PlannedVaultImage {
  readonly place: 'vault';
  readonly of: FileOf;
  readonly path: string;
  /** The token of the library whose picture it is (`chosenTokens`); `link`: the note is to be the token's. */
  readonly token?: { readonly id: string; readonly link: boolean };
}

/** Where a statblock's art or a plain token goes. */
export type PlannedArt = PlannedPicture | PlannedToken | PlannedVaultImage;

export interface PlannedNote {
  readonly id: string;
  readonly path: string;
  readonly name: string;
  readonly fields: StatblockFields;
  /** The library template the note names; `null`: the book's. */
  readonly templateId: string | null;
  /** The picture it names: its art's, or that of the token drawn for it, which is one of the plan's `tokens`. */
  readonly art: PlannedArt | null;
}

export interface BookPlan {
  readonly notes: readonly PlannedNote[];
  readonly tokens: readonly PlannedArt[];
  /** Tokens of statblocks without a picture, whose notes name none. */
  readonly initials: readonly PlannedToken[];
  /** Pictures an earlier save wrote beside the notes that no note of this one names any more, or whose token is in the library now. */
  readonly stale: readonly WrittenFile[];
}

/** File names (without extension) already in each folder the save writes to. */
export interface TakenNames {
  readonly notes: readonly string[];
  readonly art: readonly string[];
  readonly tokens: readonly string[];
}

export interface PlanNames {
  /** What a statblock without a name is called. */
  readonly unnamed: string;
  /** What a token without a name is called. */
  readonly token: string;
}

const INITIALS_KEY = 'initials|';

/** Whether a library token shows initials, for want of a picture. */
export const madeOfInitials = ({ art }: Pick<TokenMade, 'art'>): boolean => art.startsWith(INITIALS_KEY);

/** What a piece of art is: the same crop, the same vault file or the same initials. */
export function artKey(art: TokenArt): string {
  switch (art.kind) {
    case 'crop': return cropKey(art.crop);
    case 'vault': return vaultKey(art.path);
    case 'initials': return `${INITIALS_KEY}${art.letters}`;
  }
}

/** What a library token is made from: its art, name and note. */
export function tokenMade(token: Pick<PlannedToken, 'art' | 'name' | 'statblockPath'>): TokenMade {
  return { art: artKey(token.art), name: token.name, statblockPath: token.statblockPath };
}

function baseName(path: string): string {
  const file = path.slice(path.lastIndexOf('/') + 1);
  const dot = file.lastIndexOf('.');
  return dot > 0 ? file.slice(0, dot) : file;
}

function takenSet(names: readonly string[], saved: readonly WrittenFile[], kind: FileOf['kind']): Set<string> {
  return new Set([...names, ...saved.filter((file) => file.of.kind === kind).map((file) => baseName(file.path))].map(nameKey));
}

const NONE_CHOSEN: ReadonlyMap<string, readonly ChosenToken[]> = new Map();

/** `collectionId` names the collection of Atlas's library the tokens go into; without one they are pictures. `chosen`: the library's tokens by their pictures. */
export function planBook(draft: BookDraft, taken: TakenNames, names: PlanNames, collectionId: string | null = null, chosen = NONE_CHOSEN): BookPlan {
  const saved = new Map(draft.saved.map((file) => [fileKey(file.of), file]));
  const notesTaken = takenSet(taken.notes, draft.saved, 'note');
  const artTaken = takenSet(taken.art, draft.saved, 'art');
  const tokensTaken = takenSet(taken.tokens, draft.saved, 'token');
  const artFolder = pathIn(draft.folder, ART_FOLDER);
  const tokenFolder = pathIn(draft.folder, TOKEN_FOLDER);
  const planned = new Set<string>();
  const recorded = new Map(draft.library.map((token) => [fileKey(token.of), token]));
  const linked = new Set<string>();
  /** The token whose picture is a statblock's art; `null` for a picture of none, or of the token an import made of that very art. */
  const chosenToken = (of: LibraryToken['of'], source: DraftArt): NonNullable<PlannedVaultImage['token']> | null => {
    const token = source.kind === 'vault' ? tokenShown(source, chosen) : null;
    const own = recorded.get(fileKey(of));
    if (!token || (own?.tokenId === token.id && own.made.art === artKey(source))) return null;
    // Of several statblocks that show one token the first has it.
    const link = token.free && !linked.has(token.id);
    if (link) linked.add(token.id);
    return { id: token.id, link };
  };
  /** A token of the library, whose own art stays as `kept` where the draft gives it none. */
  const libraryToken = (of: LibraryToken['of'], art: TokenArt, name: string, statblockPath: string | null, into: string, kept?: string): PlannedToken => {
    planned.add(fileKey(of));
    // Atlas names the token's picture file after it, and a longer name than a note's is no file name it can write.
    const token = { art, name: name.slice(0, MAX_NAME_LENGTH).trim(), collectionId: into, statblockPath };
    return { place: 'library', of, ...token, made: { ...tokenMade(token), ...(kept === undefined ? {} : { art: kept }) } };
  };
  const art = (of: LibraryToken['of'], source: DraftArt, name: string, statblockPath: string | null, folder: string, used: Set<string>): PlannedArt => {
    const token = chosenToken(of, source);
    if (token && source.kind === 'vault') return { place: 'vault', of, path: source.path, token };
    if (collectionId !== null) return libraryToken(of, source, name, statblockPath, collectionId);
    // A picture an earlier save drew for this statblock is no longer asked for.
    if (source.kind === 'vault') return { place: 'vault', of, path: source.path };
    planned.add(fileKey(of));
    const before = saved.get(fileKey(of));
    return { place: 'file', of, crop: source.crop, path: before?.path ?? pathIn(folder, `${freeName(safeNoteName(name, names.token), used)}.${PICTURE_EXTENSION}`) };
  };
  const { statblocks: written, tokens: waiting } = waitingFor(draft, draft.saveScope);
  const nameOf = (statblock: DraftStatblock): string => statblockName(statblock) ?? names.unnamed;
  const notePaths = new Map(written.map((statblock) => [statblock.id, saved.get(fileKey({ kind: 'note', id: statblock.id }))?.path ?? pathIn(draft.folder, `${freeName(safeNoteName(nameOf(statblock), names.unnamed), notesTaken)}.md`)]));
  const drawn = drawnTokens(draft);
  // The note of a statblock without art names the token drawn for it, imported before or not.
  const planning = new Set([...waiting, ...written.flatMap((statblock) => wornToken(draft, statblock) ?? [])]);
  // One drawn beside a statblock's own art is only linked to its note, where Atlas still has it.
  const linking = new Set(written.flatMap(({ id }) => { const token = drawn.get(id); return token && !planning.has(token) ? [token] : []; }));
  const tokens = new Map<DraftToken, PlannedArt>(draft.tokens.filter((token) => planning.has(token) || (collectionId !== null && linking.has(token))).map((token) => {
    const statblock = statblockOf(token, draft);
    const notePath = statblock && (notePaths.get(statblock.id) ?? saved.get(fileKey({ kind: 'note', id: statblock.id }))?.path);
    // One drawn for a statblock goes by its name, corrected since or not.
    const name = (token.statblock !== undefined && statblock && statblockName(statblock)) || token.name.trim() || names.token;
    const made = art({ kind: 'token', id: token.id }, { kind: 'crop', crop: token.crop }, name, notePath ?? null, tokenFolder, tokensTaken);
    if (made.place !== 'library') return [token, made] as const;
    const again = token.again === true || (statblock?.again === true && drawn.get(statblock.id) === token);
    return [token, { ...made, ...(linking.has(token) ? { linkOnly: true as const } : {}), ...(again ? { again: true as const } : {}) }] as const;
  }));
  const notes = written.map((statblock): PlannedNote => {
    planned.add(fileKey({ kind: 'note', id: statblock.id }));
    const name = nameOf(statblock);
    const path = notePaths.get(statblock.id) ?? '';
    const token = drawn.get(statblock.id);
    // A picture is named after its note, a token after its statblock.
    const own = statblock.art && art({ kind: 'art', id: statblock.id }, statblock.art, collectionId === null ? baseName(path) : name, path, artFolder, artTaken);
    const picture = own ? (statblock.again && own.place === 'library' ? { ...own, again: true as const } : own) : (token && tokens.get(token)) ?? null;
    return { id: statblock.id, path, name, fields: statblock.fields, templateId: statblock.templateId, art: picture };
  });
  const initials = collectionId === null || !makesInitials(draft) ? [] : written.flatMap((statblock): PlannedToken[] => {
    const of = { kind: 'art', id: statblock.id } as const;
    const before = recorded.get(fileKey(of));
    const drawnBefore = before?.made.art.startsWith(INITIALS_KEY) === true;
    // The token its art made before stays as it is, since maps may have placed it; one an earlier import made keeps its picture.
    if (statblock.art || drawn.has(statblock.id) || (before && !drawnBefore && !before.linked)) return [];
    const made = libraryToken(of, initialsOf(statblock, nameOf(statblock)), nameOf(statblock), notePaths.get(statblock.id) ?? null, collectionId, before && !drawnBefore ? before.made.art : undefined);
    return [statblock.again ? { ...made, again: true } : made];
  });
  const library = new Set([...notes.map((note) => note.art), ...tokens.values()].flatMap((each) => (each?.place === 'library' ? [fileKey(each.of)] : [])));
  // The art of a statblock this save writes is this save's to settle; any other's stays as it is.
  const settled = new Set(written.map((statblock) => fileKey({ kind: 'art', id: statblock.id })));
  // A picture the note of a statblock this save does not write still names stays with it, and one another note names now.
  const named = new Set([
    ...draft.saved.flatMap((file) => (file.of.kind === 'note' && !planned.has(fileKey(file.of)) && file.image ? [file.image] : [])),
    ...notes.flatMap(({ art }) => (art?.place === 'vault' ? [art.path] : [])),
  ]);
  return {
    notes,
    tokens: [...tokens.values()],
    initials,
    stale: draft.saved.filter((file) => !named.has(file.path) && (library.has(fileKey(file.of)) || (settled.has(fileKey(file.of)) && !planned.has(fileKey(file.of))))),
  };
}
