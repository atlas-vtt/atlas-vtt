import { freeName, MAX_NAME_LENGTH, pathIn, safeNoteName } from '../noteNames';
import { statblockName, type StatblockFields } from '../scanJobTypes';
import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import { boxesOf } from './ground';
import { printedParts } from './printedParts';
import { fileKey, inSaveScope, type BookDraft, type Crop, type DraftArt, type DraftStatblock, type FileOf, type LibraryArt, type LibraryToken, type TokenMade, type WrittenFile } from './bookDraft';

/**
 * Where a book's save puts everything: a note per statblock the save writes (every ticked one, or
 * only the ticked ones with art) in the folder; its art and each plain token as a token of Atlas's
 * library in the chosen collection, or without one as pictures beside the notes (`art/<note
 * name>.png`, `tokens/<name>.png`), art from the vault staying where it is. A token chosen from the
 * library is used as it is. A file an earlier save wrote keeps its path, so saving again writes no
 * second copy; a new name is free in its folder. No save takes away a note or a token: what earlier
 * saves made of a statblock left out of this one, taken out of the book or without art now stays, in the vault, in
 * Atlas and in the draft's record, so the statblock finds it again. Only a picture beside a note goes, once the note
 * names another or none. Pure.
 */

export const ART_FOLDER = 'art';
export const TOKEN_FOLDER = 'tokens';
export const PRINT_FOLDER = 'print';
export const PRINT_EXTENSION = 'webp';
export const PICTURE_EXTENSION = 'png';

/** A picture written beside the notes. */
export interface PlannedPicture {
  readonly place: 'file';
  readonly of: FileOf;
  readonly path: string;
  readonly crop: Crop;
}

/** Art a token is made from: anything but a token of the library. */
export type TokenArt = Exclude<DraftArt, LibraryArt>;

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
}

/** A token of the library the user chose as a statblock's art: no token is made, and the note names its picture. */
export interface PlannedChosenToken {
  readonly place: 'chosen';
  readonly of: LibraryToken['of'];
  readonly tokenId: string;
  readonly imagePath: string;
  /** The statblock's name, which a failure is told by. */
  readonly name: string;
  /** The note the token is linked to; null: its link stays as it is. */
  readonly statblockPath: string | null;
  readonly made: TokenMade;
}

/** A picture of the vault a note names as its art, where it is. */
export interface PlannedVaultImage {
  readonly place: 'vault';
  readonly of: FileOf;
  readonly path: string;
}

/** Where a statblock's art or a plain token goes. */
export type PlannedArt = PlannedPicture | PlannedToken | PlannedChosenToken | PlannedVaultImage;

/** The picture of a printed statblock, every part of it, which its note's body shows. */
export interface PlannedPrint {
  readonly of: FileOf;
  readonly path: string;
  readonly parts: readonly Crop[];
}

export interface PlannedNote {
  readonly id: string;
  readonly path: string;
  readonly name: string;
  readonly fields: StatblockFields;
  /** The library template the note names; `null`: the book's. */
  readonly templateId: string | null;
  readonly art: PlannedArt | null;
  /** Where the statblock stands in the book, by which its note is found again (`importRecord`). */
  readonly frame: BoxedStatblock;
  readonly print?: PlannedPrint;
}

export interface BookPlan {
  readonly notes: readonly PlannedNote[];
  readonly tokens: readonly PlannedArt[];
  /** Pictures an earlier save wrote beside the notes that no note of this one names any more, or whose token is in the library now. */
  readonly stale: readonly WrittenFile[];
  /**
   * Tokens the draft no longer asks for that stay in the library, forgotten: a token drawn on the pages and removed from
   * the book, which is the user's from then on, and a token the user chose from the library.
   */
  readonly letGo: readonly LibraryToken[];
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

/** What a picture is made from: the same crop makes the same picture. */
export function cropKey(crop: Crop): string {
  return `${crop.page}|${crop.rect.map((value) => value.toFixed(2)).join(',')}`;
}

/** What a piece of art is: the same crop, the same vault file or the same library token. */
export function artKey(art: DraftArt): string {
  switch (art.kind) {
    case 'crop': return cropKey(art.crop);
    case 'vault': return `vault|${art.path}`;
    case 'library': return `library|${art.tokenId}`;
  }
}

/** The library token chosen as a statblock's art, linked to its note where it linked none. */
function chosenToken(of: LibraryToken['of'], art: LibraryArt, name: string, notePath: string): PlannedChosenToken {
  const statblockPath = art.linksNote ? null : notePath;
  return { place: 'chosen', of, tokenId: art.tokenId, imagePath: art.imagePath, name, statblockPath, made: { art: artKey(art), name, statblockPath } };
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
  return new Set([...names, ...saved.filter((file) => file.of.kind === kind).map((file) => baseName(file.path))].map((name) => name.toLowerCase()));
}

/** A token the draft forgets once it no longer asks for it; a statblock's own art token stays recorded, so art given again changes it in place. */
function forgotten(token: LibraryToken): boolean {
  return token.chosen === true || token.of.kind === 'token';
}

/** `collectionId` names the collection of Atlas's library the tokens go into; without one they are pictures. */
export function planBook(draft: BookDraft, taken: TakenNames, names: PlanNames, collectionId: string | null = null): BookPlan {
  const saved = new Map(draft.saved.map((file) => [fileKey(file.of), file]));
  const notesTaken = takenSet(taken.notes, draft.saved, 'note');
  const artTaken = takenSet(taken.art, draft.saved, 'art');
  const tokensTaken = takenSet(taken.tokens, draft.saved, 'token');
  const artFolder = pathIn(draft.folder, ART_FOLDER);
  const tokenFolder = pathIn(draft.folder, TOKEN_FOLDER);
  const planned = new Set<string>();
  /** A note that has its picture keeps it, though later ones get none. */
  const printOf = (statblock: DraftStatblock, notePath: string): Pick<PlannedNote, 'print'> => {
    const of: FileOf = { kind: 'print', id: statblock.id };
    const before = saved.get(fileKey(of));
    if (!draft.schema || (draft.noPrints && !before)) return {};
    planned.add(fileKey(of));
    // Notes are named each their own, and so are their pictures.
    return { print: { of, path: before?.path ?? pathIn(pathIn(draft.folder, PRINT_FOLDER), `${baseName(notePath)}.${PRINT_EXTENSION}`), parts: printedParts(statblock) } };
  };
  const art = (of: LibraryToken['of'], source: DraftArt, name: string, statblockPath: string | null, folder: string, used: Set<string>): PlannedArt => {
    if (source.kind === 'library') {
      if (collectionId === null || statblockPath === null) return { place: 'vault', of, path: source.imagePath };
      planned.add(fileKey(of));
      return chosenToken(of, source, name, statblockPath);
    }
    if (collectionId !== null) {
      planned.add(fileKey(of));
      // Atlas names the token's picture file after it, and a longer name than a note's is no file name it can write.
      const token = { art: source, name: name.slice(0, MAX_NAME_LENGTH).trim(), collectionId, statblockPath };
      return { place: 'library', of, ...token, made: tokenMade(token) };
    }
    // A picture an earlier save drew for this statblock is no longer asked for.
    if (source.kind === 'vault') return { place: 'vault', of, path: source.path };
    planned.add(fileKey(of));
    const before = saved.get(fileKey(of));
    return { place: 'file', of, crop: source.crop, path: before?.path ?? pathIn(folder, `${freeName(safeNoteName(name, names.token), used)}.${PICTURE_EXTENSION}`) };
  };
  const written = draft.statblocks.filter((statblock) => inSaveScope(statblock, draft.saveScope));
  const notes = written.map((statblock): PlannedNote => {
    const of: FileOf = { kind: 'note', id: statblock.id };
    planned.add(fileKey(of));
    const name = statblockName(statblock) ?? names.unnamed;
    const before = saved.get(fileKey(of));
    const path = before?.path ?? pathIn(draft.folder, `${freeName(safeNoteName(name, names.unnamed), notesTaken)}.md`);
    // A picture is named after its note, a token after its statblock.
    const picture = statblock.art ? art({ kind: 'art', id: statblock.id }, statblock.art, collectionId === null ? baseName(path) : name, path, artFolder, artTaken) : null;
    return { id: statblock.id, path, name, fields: statblock.fields, templateId: statblock.templateId, art: picture, frame: boxesOf(statblock), ...printOf(statblock, path) };
  });
  const tokens = draft.tokens.map((token) => art({ kind: 'token', id: token.id }, { kind: 'crop', crop: token.crop }, token.name.trim() || names.token, null, tokenFolder, tokensTaken));
  const library = new Set([...notes.map((note) => note.art), ...tokens].flatMap((each) => (each?.place === 'library' || each?.place === 'chosen' ? [fileKey(each.of)] : [])));
  // The art of a statblock this save writes, and the tokens drawn on the pages, are this save's to settle; any other's stay as they are.
  const settled = new Set(written.map((statblock) => fileKey({ kind: 'art', id: statblock.id })));
  const unasked = draft.library.filter((token) => forgotten(token) && !library.has(fileKey(token.of)) && (token.of.kind === 'token' || settled.has(fileKey(token.of))));
  return {
    notes,
    tokens,
    stale: draft.saved.filter((file) => library.has(fileKey(file.of)) || (settled.has(fileKey(file.of)) && !planned.has(fileKey(file.of)))),
    // Without a collection the library is not reached: its tokens stay as they are.
    letGo: collectionId === null ? [] : unasked,
  };
}
