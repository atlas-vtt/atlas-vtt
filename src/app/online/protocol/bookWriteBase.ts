import type { BookPin } from './bookMap.ts';
import type { BookNote } from './bookNotes.ts';
import type { PlayerBook, PlayerBookMessage } from './book.ts';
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
 * whatever the thing reads by now, and for no other; and a write without a number is held against its `on` too.
 * A GM below it takes the first for one made on something else, and leaves the second unread.
 */
export const CHARACTER_BASE_GM_LEVEL = 21;

/** What names the character a write is for, and nothing of what the thing it changes read. */
export const characterBase = (who: string | null): string => writeBase(who, null);

const noteText = ({ title, body, quest }: BookNote): SheetRaw => ({ title, body, quest: quest ?? null });
const pinText = ({ map, x, y, kind, title, body }: BookPin): SheetRaw => ({ map: map ?? null, x, y, kind, title, body });

/**
 * What a book holds of the thing a write is about, null for nothing: also for what is told as the change it
 * is (coins), and where the last word counts whatever was there (a folder, an order, what lies in a slot).
 */
export function heldInBook(book: Pick<PlayerBook, 'character' | 'notes' | 'pins' | 'slots'>, edit: PlayerBookMessage): SheetRaw {
  const note = (id: string): BookNote | undefined => book.notes.find((held) => held.id === id);
  const pin = (id: string): BookPin | undefined => book.pins.find((held) => held.id === id);
  switch (edit.t) {
    case 'book-note':
    case 'book-note-delete': {
      const held = note(edit.t === 'book-note' ? edit.note.id : edit.id);
      return held === undefined ? null : noteText(held);
    }
    case 'book-pin':
    case 'book-pin-delete': {
      const held = pin(edit.t === 'book-pin' ? edit.pin.id : edit.id);
      return held === undefined ? null : pinText(held);
    }
    case 'book-share':
      return (edit.kind === 'note' ? note(edit.id) : pin(edit.id))?.shared ?? null;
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
