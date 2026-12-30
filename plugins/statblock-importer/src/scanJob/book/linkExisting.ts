import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { baseProperties, TEMPLATE_KEY, type NoteProperties } from '../noteText';
import { statblockName } from '../scanJobTypes';
import { fileKey, withArt, type BookDraft, type DraftStatblock, type LibraryToken, type WrittenFile } from './bookDraft';
import { artKey } from './bookPlan';
import type { CollectionToken, FolderNote, Matches } from './existingMatches';
import { sameProperty } from './noteMerge';

/**
 * Notes and tokens found where a save would write (`existingMatches`), taken into the draft as if
 * an earlier save had made them, so the save changes them in place and later saves know them.
 *
 * Nobody knows which keys of such a note the user changed, so the book's reading stands in for what
 * the earlier save wrote. Where the user changed a value in the book, the book's value is written.
 * Elsewhere a value of the note that differs from the reading is taken for the user's and taken into
 * the book; a key the note lacks gets the book's value; keys only the note has, and its body, stay.
 * The note names the book's template, which its values are shaped for. Pure.
 */

/** The fingerprint of a note no save wrote: never that of a text, so the note counts as the user's and is never written whole or trashed. */
export const LINKED = 'linked';

/**
 * The base of a linked note: per key the note holds, the book's reading where the book's values
 * still agree with it, else the note's value. Adopt then takes the note's value where it differs
 * from the reading, and the merge writes the book's value where the book changed it. The template
 * key is the note's own, so the merge writes the book's.
 */
function linkedBase(statblock: DraftStatblock, note: FolderNote, unnamed: string): NoteProperties {
  const ours = baseProperties(statblock.fields, statblockName(statblock) ?? unnamed, '');
  const read = baseProperties(statblock.read, statblockName({ fields: statblock.read }) ?? unnamed, '');
  const base: Record<string, FieldValue> = {};
  for (const [key, value] of Object.entries(note.properties)) {
    const reading = read[key];
    const taken = key === TEMPLATE_KEY || !sameProperty(ours[key], reading) ? value : reading;
    if (taken !== undefined) base[key] = taken;
  }
  return base;
}

function linkedNote(statblock: DraftStatblock, note: FolderNote, unnamed: string): WrittenFile {
  // A picture the vault does not have is no art, and the note keeps naming it: it may still come, or be a link.
  const image = statblock.art === null && !note.pictured ? null : note.image;
  return { of: { kind: 'note', id: statblock.id }, path: note.path, written: LINKED, made: LINKED, image, base: linkedBase(statblock, note, unnamed) };
}

/** The token as it is now: a save changes only the parts the draft asks otherwise for, so its own picture is never drawn again. */
function linkedToken(of: LibraryToken['of'], token: CollectionToken): LibraryToken {
  return { of, tokenId: token.id, imagePath: token.imagePath, made: { art: artKey({ kind: 'vault', path: token.imagePath }), name: token.name, statblockPath: token.statblockPath }, linked: true };
}

export function linkExisting(draft: BookDraft, matches: Matches, unnamed: string): BookDraft {
  if (matches.length === 0) return draft;
  const statblocks = new Map(draft.statblocks.map((statblock) => [statblock.id, statblock]));
  const saved = new Map(draft.saved.map((file) => [fileKey(file.of), file]));
  const library = new Map(draft.library.map((token) => [fileKey(token.of), token]));
  for (const match of matches) {
    const statblock = statblocks.get(match.id);
    if (!statblock) continue;
    if (match.note) {
      saved.set(fileKey({ kind: 'note', id: statblock.id }), linkedNote(statblock, match.note, unnamed));
      // A statblock without art shows the note's picture, which its token is made from.
      if (statblock.art === null && match.note.image !== null && match.note.pictured) statblocks.set(statblock.id, withArt(statblock, { kind: 'vault', path: match.note.image }));
    }
    if (match.token) library.set(fileKey({ kind: 'art', id: statblock.id }), linkedToken({ kind: 'art', id: statblock.id }, match.token));
  }
  return { ...draft, statblocks: draft.statblocks.map((statblock) => statblocks.get(statblock.id) ?? statblock), saved: [...saved.values()], library: [...library.values()] };
}

/** The draft for one save that leaves the matched statblocks out; the book keeps them ticked. */
export function leaveOut(draft: BookDraft, matches: Matches): BookDraft {
  if (matches.length === 0) return draft;
  const statblocks = new Set(matches.map((match) => match.id));
  return { ...draft, statblocks: draft.statblocks.map((statblock) => (statblocks.has(statblock.id) ? { ...statblock, included: false } : statblock)) };
}

/**
 * The draft without what earlier imports recorded of statblocks and tokens it no longer has: their notes, tokens and
 * pictures are the user's from then on, and one the draft makes anew finds them by their name (`existingMatches`). The
 * library's token of a square taken out of the book stays recorded: no other square has its id, and a step back that
 * brings the square again finds it imported.
 */
export function withoutGone(draft: BookDraft): BookDraft {
  const there = new Set([...draft.statblocks.map(({ id }) => id), ...draft.tokens.map(({ id }) => id)]);
  const has = ({ of }: { readonly of: WrittenFile['of'] }): boolean => of.kind === 'template' || there.has(of.id);
  const kept = (token: LibraryToken): boolean => token.of.kind === 'token' || has(token);
  return draft.saved.every(has) && draft.library.every(kept) ? draft : { ...draft, saved: draft.saved.filter(has), library: draft.library.filter(kept) };
}
