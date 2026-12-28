import { GM_LEVEL, MAX_SAVED_BOOK_BYTES, type FoundEntry, type NoteLinks, type SavedBook, type SavedMessage } from '../../protocol/index.ts';
import type { LinkedNoteMessage } from '../book/NoteLinks.ts';

/** What of a player's book is known at once: every message a page is sent as it joins, its links among them, and the notes found at its world map's signs. */
export interface BuiltBook {
  readonly messages: readonly SavedMessage[];
  readonly found: readonly FoundEntry[];
  /** The links its `book-links` holds. */
  readonly links: NoteLinks;
}

/** A saved book, and the text it is compared by. */
export interface SavedText {
  readonly book: SavedBook;
  readonly text: string;
}

/** How new a saved book is, as its `book` message says it (`SaveBookRequest.at`). */
export function atIn({ messages }: SavedBook): { readonly at?: number } {
  const [first] = messages;
  return first?.t === 'book' && first.at !== undefined ? { at: first.at } : {};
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
  return { book, text: JSON.stringify(book) };
}
