import { isReservedKey } from '../../atlasModel/statblocks/model/reservedKeys';
import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { baseProperties, IMAGE_KEY, type NoteProperties } from '../noteText';
import { statblockName } from '../scanJobTypes';
import { withArt, type BookDraft, type DraftStatblock, type WrittenFile } from './bookDraft';
import { sameProperty } from './noteMerge';

/**
 * What the user changed in the vault, taken into a book's draft: the values and the picture of the
 * notes saves wrote. The vault is the newer word where a note differs from what the last save wrote
 * or agreed with (the record's base): its value goes into the statblock, and the base moves to it,
 * so a later edit of the same key in the book is written again. Pure.
 */

/** A note a save recorded, as the vault holds it now. */
export interface VaultNote {
  /** The statblock it is of. */
  readonly id: string;
  readonly path: string;
  /** Its properties as a save would have written them, without the picture (`tidyProperties`). */
  readonly properties: NoteProperties;
  readonly image: string | null;
  /** The vault has the picture its `image` names, so it can be the statblock's art. */
  readonly pictured: boolean;
  /** Its text is still as the save that recorded it wrote it. */
  readonly asWritten: boolean;
}

/** The statblock's markers and Atlas's reserved keys are never values of a statblock; the picture is its art. */
function adoptable(key: string): boolean {
  return key !== IMAGE_KEY && !isReservedKey(key);
}

/**
 * What a note recorded before records kept a base is measured against: the note itself where it is
 * still as written, else the draft's values, so every value that differs counts as the user's.
 */
function baseOf(file: WrittenFile, note: VaultNote, statblock: DraftStatblock): NoteProperties {
  return file.base ?? (note.asWritten ? note.properties : baseProperties(statblock.fields, statblockName(statblock) ?? '', ''));
}

/**
 * A picture the note names other than the one a save last set is the statblock's art now. None takes
 * the art away, and marks the statblock so that its library token stays (`artRemovedInVault`).
 */
function withNoteArt(statblock: DraftStatblock, file: WrittenFile, image: string | null): DraftStatblock {
  const last = file.image === undefined ? image : file.image;
  if (image === last) return statblock;
  return withArt(statblock, image === null ? null : { kind: 'vault', path: image }, image === null);
}

function adoptNote(statblock: DraftStatblock, file: WrittenFile, note: VaultNote): { readonly statblock: DraftStatblock; readonly file: WrittenFile } {
  const base = baseOf(file, note, statblock);
  const fields: Record<string, FieldValue> = { ...statblock.fields };
  const nextBase: Record<string, FieldValue> = { ...base };
  let fieldsChanged = false;
  let baseMoved = false;
  for (const key of new Set([...Object.keys(base), ...Object.keys(note.properties)])) {
    const value = note.properties[key];
    if (!adoptable(key) || sameProperty(value, base[key])) continue;
    baseMoved = true;
    fieldsChanged ||= !sameProperty(value, statblock.fields[key]);
    for (const target of [fields, nextBase]) {
      if (value === undefined) Reflect.deleteProperty(target, key);
      else target[key] = value;
    }
  }
  // A picture the vault does not have says nothing yet: a path still being typed, or a picture that is gone.
  const image = note.image === null || note.pictured || file.image === undefined ? note.image : file.image;
  const pictured = withNoteArt(statblock, file, image);
  const nextStatblock = fieldsChanged ? { ...pictured, fields } : pictured;
  const nextFile = file.base === undefined || baseMoved || image !== file.image ? { ...file, base: nextBase, image } : file;
  return { statblock: nextStatblock, file: nextFile };
}

/** The draft with what `notes` hold where the user changed them; the same object where nothing changed. A note read at another path than its record's is passed over. */
export function adoptNotes(draft: BookDraft, notes: readonly VaultNote[]): BookDraft {
  const byId = new Map(notes.map((note) => [note.id, note]));
  const statblocks = new Map(draft.statblocks.map((statblock) => [statblock.id, statblock]));
  let changed = false;
  const saved = draft.saved.map((file) => {
    const note = file.of.kind === 'note' ? byId.get(file.of.id) : undefined;
    const statblock = note?.path === file.path ? statblocks.get(note.id) : undefined;
    if (!note || !statblock) return file;
    const adopted = adoptNote(statblock, file, note);
    statblocks.set(note.id, adopted.statblock);
    changed ||= adopted.statblock !== statblock || adopted.file !== file;
    return adopted.file;
  });
  return changed ? { ...draft, saved, statblocks: draft.statblocks.map((statblock) => statblocks.get(statblock.id) ?? statblock) } : draft;
}

/** Where `path` is after the file or folder at `from` moved to `to`; `null` where it is not under it. */
function movedPath(path: string, from: string, to: string): string | null {
  if (path === from) return to;
  return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : null;
}

/**
 * The draft after a file or folder moved in the vault: every path it records under it follows (the
 * files saves wrote, the pictures of the library's tokens, vault art, chosen tokens' pictures and the
 * notes' folder), so the next save writes where the files are now. A note still names the picture a
 * save set, and the next save names the moved one in it.
 */
export function movePaths(draft: BookDraft, from: string, to: string): BookDraft {
  let changed = false;
  const move = (path: string): string => {
    const moved = movedPath(path, from, to);
    changed ||= moved !== null;
    return moved ?? path;
  };
  const saved = draft.saved.map((file) => {
    const path = move(file.path);
    return path === file.path ? file : { ...file, path };
  });
  const library = draft.library.map((token) => {
    const imagePath = move(token.imagePath);
    return imagePath === token.imagePath ? token : { ...token, imagePath };
  });
  const statblocks = draft.statblocks.map((statblock) => {
    const { art } = statblock;
    if (art?.kind === 'library') {
      const imagePath = move(art.imagePath);
      return imagePath === art.imagePath ? statblock : { ...statblock, art: { ...art, imagePath } };
    }
    if (art?.kind !== 'vault') return statblock;
    const path = move(art.path);
    return path === art.path ? statblock : { ...statblock, art: { kind: 'vault', path } as const };
  });
  const folder = move(draft.folder);
  return changed ? { ...draft, saved, library, statblocks, folder } : draft;
}
