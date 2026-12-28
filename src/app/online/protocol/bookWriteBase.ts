import type { BookPin } from './bookMap.ts';
import type { BookNote } from './bookNotes.ts';
import type { PlayerBook, PlayerBookMessage } from './book.ts';
import type { WritingShare } from './writingShare.ts';
import { sheetBase, type SheetRaw } from './sheetValues.ts';

/**
 * What names the state a write was made on (`WriteStamp.on`): the character it goes to (`BookCharacter.who`,
 * null for the player's own notes and pins) and what the thing it changes read (`held`: `heldInBook`,
 * `heldInStatblock`). Page and GM's Atlas each work it out by the same function, over the page's book and over
 * what the GM's Atlas shows that player, so a write is made only on what its player saw.
 */
export const writeBase = (who: string | null, held: SheetRaw): string => sheetBase([who, held]);

/**
 * From this GM level on a write whose `on` names its character alone (`characterBase`) is made for that character
 * whatever the thing reads by now, and for no other; a write without a number is held against its `on` too; and one of
 * a note or pin, its text, its readers or its end, is made on both what it reads and who reads it (`wholeInBook`).
 * A GM below it takes the first and the last for made on something else, and leaves the second unread.
 */
export const CHARACTER_BASE_GM_LEVEL = 21;

/** What names the character a write is for, and nothing of what the thing it changes read. */
export const characterBase = (who: string | null): string => writeBase(who, null);

const noteText = ({ title, body, quest }: BookNote): SheetRaw => ({ title, body, quest: quest ?? null });
const pinText = ({ map, x, y, kind, title, body }: BookPin): SheetRaw => ({ map: map ?? null, x, y, kind, title, body });

type Books = Pick<PlayerBook, 'character' | 'notes' | 'pins' | 'slots'>;
type Writing = { readonly text: SheetRaw; readonly shared: WritingShare | null };

/** The note or pin a write is about as a book holds it, what it reads and who reads it: null for none there, undefined for a write about anything else. */
function writingIn(book: Books, edit: PlayerBookMessage): Writing | null | undefined {
  const note = (id: string): Writing | null => {
    const held = book.notes.find((each) => each.id === id);
    return held === undefined ? null : { text: noteText(held), shared: held.shared ?? null };
  };
  const pin = (id: string): Writing | null => {
    const held = book.pins.find((each) => each.id === id);
    return held === undefined ? null : { text: pinText(held), shared: held.shared ?? null };
  };
  switch (edit.t) {
    case 'book-note': return note(edit.note.id);
    case 'book-note-delete': return note(edit.id);
    case 'book-pin': return pin(edit.pin.id);
    case 'book-pin-delete': return pin(edit.id);
    case 'book-share': return edit.kind === 'note' ? note(edit.id) : pin(edit.id);
    default: return undefined;
  }
}

/**
 * What a book holds of the thing a write is about, null for nothing: also for what is told as the change it
 * is (coins), and where the last word counts whatever was there (a folder, an order, what lies in a slot).
 */
export function heldInBook(book: Books, edit: PlayerBookMessage): SheetRaw {
  const writing = writingIn(book, edit);
  if (writing !== undefined) return (edit.t === 'book-share' ? writing?.shared : writing?.text) ?? null;
  switch (edit.t) {
    case 'book-slots':
      return { hidden: book.slots.hidden, own: book.slots.own.map(({ id, name }) => ({ id, name })) };
    case 'book-resource': {
      // A step counts whatever the value is by now
      if (edit.add !== undefined) return null;
      const held = book.character?.resources.find((resource) => resource.key === edit.key);
      return held === undefined ? null : { current: held.current, max: held.max };
    }
    default:
      return null;
  }
}

/**
 * The same, of a note or pin both what it reads and who reads it (`CHARACTER_BASE_GM_LEVEL`): a text is written for
 * those who read it as its player saw it, and shown to more as it read then, so neither goes in where the other is
 * another by now.
 */
export function wholeInBook(book: Books, edit: PlayerBookMessage): SheetRaw {
  const writing = writingIn(book, edit);
  return writing === undefined ? heldInBook(book, edit) : writing;
}

/** Whether a write was made on what a book holds: as a page tells a GM of today, or one of before. */
export const isMadeOn = (on: string, who: string | null, book: Books, edit: PlayerBookMessage): boolean => [wholeInBook(book, edit), heldInBook(book, edit)].some((held) => on === writeBase(who, held));
