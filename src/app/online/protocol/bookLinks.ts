import { parseFoundNote, type FoundNote } from './logShown.ts';
import { MAX_EMBED_TARGET } from './questText.ts';
import { isRecord } from './shape.ts';

/** From this GM level on links in the GM's texts open the notes they name (`book-links`, `note-ask`). */
export const NOTE_LINKS_GM_LEVEL = 20;
/** The most links one place of a page names, and one opened note. */
export const MAX_NOTE_LINKS = 300;

const LINK_ID = /^[0-9a-f]{24}$/;

/**
 * A link of the GM's text that opens a note: what the text writes between its brackets, and the id
 * the GM's Atlas made for the note it leads to. The id is random and says nothing of the note; a
 * link the player may not open is not named at all.
 */
export interface NoteLink {
  readonly target: string;
  readonly id: string;
}

/**
 * The target that stands for the link an ability's or a spell's name is, by its list and key: the
 * name goes out as plain words, and what it links is named nowhere. No link writes a bar in its target.
 */
export const abilityLinkTarget = (list: string, key: string): string => `|${list}|${key}`;

/** The texts of a page whose links open notes: the character's sheet, the items, the quests and the notes found at pins. */
export const NOTE_LINK_PLACES = ['sheet', 'items', 'quests', 'found'] as const;
export type NoteLinkPlace = (typeof NOTE_LINK_PLACES)[number];

/** The links one player may open, place by place; a place without any is left out. */
export type NoteLinks = Partial<Readonly<Record<NoteLinkPlace, readonly NoteLink[]>>>;

/** A note a link opened: its title, text and images as a found note's, and the links in it that open further. */
export interface LinkedNote extends FoundNote {
  readonly links?: readonly NoteLink[];
}

/** Sent to one player: the links their page may open now, whole each time; and the note they asked for (null: they may not read it, or it is gone). */
export type NoteLinkMessage =
  | { readonly t: 'book-links'; readonly links: NoteLinks }
  | { readonly t: 'linked-note'; readonly id: string; readonly note: LinkedNote | null };

/** A player opens a link of the GM's, by the id they were told; a GM that does not know the message leaves it unread. */
export interface PlayerNoteAsk {
  readonly t: 'note-ask';
  readonly id: string;
}

const isLinkId = (value: unknown): value is string => typeof value === 'string' && LINK_ID.test(value);

/** Links as sent; one that cannot be read is left out, and so is what is past the limit. */
function parseNoteLinks(value: unknown): NoteLink[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_NOTE_LINKS).flatMap((entry): NoteLink[] => {
    if (!isRecord(entry) || typeof entry.target !== 'string' || entry.target === '' || entry.target.length > MAX_EMBED_TARGET || !isLinkId(entry.id)) return [];
    return [{ target: entry.target, id: entry.id }];
  });
}

export const isNoteLinkType = (t: unknown): t is NoteLinkMessage['t'] => t === 'book-links' || t === 'linked-note';

/** A message about the links as the page reads it, or null for anything malformed. */
export function parseNoteLinkMessage(value: Record<string, unknown>): NoteLinkMessage | null {
  if (value.t === 'book-links') {
    const links: Partial<Record<NoteLinkPlace, NoteLink[]>> = {};
    if (!isRecord(value.links)) return null;
    for (const place of NOTE_LINK_PLACES) {
      const listed = parseNoteLinks(value.links[place]);
      if (listed.length > 0) links[place] = listed;
    }
    return { t: 'book-links', links };
  }
  if (value.t !== 'linked-note' || !isLinkId(value.id)) return null;
  if (value.note === null) return { t: 'linked-note', id: value.id, note: null };
  const note = isRecord(value.note) ? parseFoundNote(value.note) : null;
  if (note === null) return null;
  const links = parseNoteLinks((value.note as Record<string, unknown>).links);
  return { t: 'linked-note', id: value.id, note: { ...note, ...(links.length > 0 && { links }) } };
}

/** What a player asks to read, as the GM reads it, or null for anything malformed. */
export const parseNoteAsk = (value: Record<string, unknown>): PlayerNoteAsk | null => (isLinkId(value.id) ? { t: 'note-ask', id: value.id } : null);
