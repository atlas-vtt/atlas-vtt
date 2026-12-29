import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import { statblockName } from '../scanJobTypes';
import { inSaveScope, type BookDraft, type DraftStatblock, type WrittenFile } from './bookDraft';
import { boxesOf, sameGround, startTogether } from './ground';

/**
 * Whose the notes imports wrote are. A draft records a note under its statblock's id, and a step taken back can leave
 * that id to a piece the book's reading found there before, or to no statblock at all. The note is of the creature it was
 * written of: the statblock under the name written, or one that starts where that one did. Pure.
 */

type Recorded = Pick<BookDraft, 'saved'>;

const noteOf = ({ saved }: Recorded, id: string): WrittenFile | undefined => saved.find((file) => file.of.kind === 'note' && file.of.id === id);

const startsAt = (note: WrittenFile, frame: BoxedStatblock): boolean => note.frame !== undefined && startTogether(note.frame, frame) && sameGround(note.frame, frame);

/** What an import recorded under the statblock's id was written of another creature. */
export function strayRecord(draft: Recorded, statblock: DraftStatblock): boolean {
  const note = noteOf(draft, statblock.id);
  if (!note?.frame || startsAt(note, boxesOf(statblock))) return false;
  return note.base?.name === undefined || note.base.name !== statblockName(statblock);
}

/** The id under which an import wrote the note of the statblock that starts where `frame` does, where no statblock of the draft is that one. */
export function writtenAt(draft: BookDraft, frame: BoxedStatblock): string | null {
  for (const note of draft.saved) {
    if (note.of.kind !== 'note' || !startsAt(note, frame)) continue;
    const { id } = note.of;
    const holder = draft.statblocks.find((statblock) => statblock.id === id);
    if (!holder || strayRecord(draft, holder)) return id;
  }
  return null;
}

/** The notes recorded, where statblock `id` of `draft` is framed as `frame` now: its note goes with it. */
export function reframedNotes(draft: BookDraft, id: string, frame: BoxedStatblock): readonly WrittenFile[] {
  const note = noteOf(draft, id);
  const holder = draft.statblocks.find((statblock) => statblock.id === id);
  if (!note?.frame || (holder && strayRecord(draft, holder) && !startsAt(note, frame))) return draft.saved;
  return draft.saved.map((file) => (file === note ? { ...file, frame } : file));
}

/**
 * The draft as an import writes it: what is recorded under the id of a statblock it writes but was written of another
 * creature is let go, so that note and its token stay as they are and the statblock gets its own.
 */
export function withoutStrays(draft: BookDraft): BookDraft {
  const strays = new Set(draft.statblocks.filter((statblock) => inSaveScope(statblock, draft.saveScope) && strayRecord(draft, statblock)).map((statblock) => statblock.id));
  if (strays.size === 0) return draft;
  const own = (each: { readonly of: WrittenFile['of'] }): boolean => each.of.kind === 'template' || each.of.kind === 'token' || !strays.has(each.of.id);
  return { ...draft, saved: draft.saved.filter(own), library: draft.library.filter(own) };
}
