import { GM_LEVEL, MAX_SAVED_BOOK_BYTES, NOTE_LINK_PLACES, type FoundEntry, type NoteLinks, type SavedBook, type SavedMessage } from '../../protocol/index.ts';
import type { LinkedNoteMessage } from '../book/NoteLinks.ts';

/** What of a player's book is known at once: every message a page is sent as it joins, its links among them, and the notes found at its world map's signs. */
export interface BuiltBook {
  readonly messages: readonly SavedMessage[];
  readonly found: readonly FoundEntry[];
  /** The links its `book-links` holds. */
  readonly links: NoteLinks;
}

/** A saved book with the notes it holds, and as the text it is compared by. */
export interface SavedText {
  readonly book: SavedBook;
  readonly notes: readonly LinkedNoteMessage[];
  readonly text: string;
}

const encoder = new TextEncoder();
const bytesOf = (text: string): number => encoder.encode(text).byteLength;

/**
 * A player's saved book: what is known at once, then as many of the notes its links lead to as fit within
 * `MAX_SAVED_BOOK_BYTES`, nearest first, whole notes left out from the far end; null where the rest is too
 * large by itself.
 */
export function savedBookOf(built: BuiltBook, notes: readonly LinkedNoteMessage[]): SavedText | null {
  const base: SavedBook = { v: 1, gmLevel: GM_LEVEL, messages: built.messages, found: built.found };
  let bytes = bytesOf(JSON.stringify(base));
  if (bytes > MAX_SAVED_BOOK_BYTES) return null;
  const kept: LinkedNoteMessage[] = [];
  for (const note of notes) {
    // Its text and the comma before it in the list of messages
    const size = bytesOf(JSON.stringify(note)) + 1;
    if (bytes + size > MAX_SAVED_BOOK_BYTES) break;
    bytes += size;
    kept.push(note);
  }
  const book: SavedBook = { ...base, messages: [...built.messages, ...kept] };
  return { book, notes: kept, text: JSON.stringify(book) };
}

/** Of the notes a saved book held, those the links `links` still lead to, breadth first: what a book saved with no time to read notes holds. */
export function notesStillReached(links: NoteLinks, notes: readonly LinkedNoteMessage[]): LinkedNoteMessage[] {
  const byId = new Map(notes.map((note) => [note.id, note]));
  const seen = new Set(NOTE_LINK_PLACES.flatMap((place) => links[place]?.map((link) => link.id) ?? []));
  const reached: LinkedNoteMessage[] = [];
  // A set hands out what is added while it is gone through: breadth first.
  for (const id of seen) {
    const note = byId.get(id);
    if (note?.note == null) continue;
    reached.push(note);
    for (const link of note.note.links ?? []) seen.add(link.id);
  }
  return reached;
}
