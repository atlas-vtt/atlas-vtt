import type { BookMessage, BookQuest, BookSharedMessage, BookStatblockMessage, PartyMessage, PlayerBook, Told } from '../../protocol/index.ts';
import { itemForPlayers } from './bookItem.ts';
import type { StoredBook } from './bookStore.ts';
import type { PlayedCharacter } from './characters.ts';
import type { Writings } from './playerWritings.ts';
import { sentOf, type SentBook } from './sentBook.ts';
import type { DrawnStatblock } from './statblockSheet.ts';
import type { WorldMapFile } from './worldMapLevels.ts';

/** What a player's book is made of at one moment. */
export interface OpeningParts {
  /** The character they play now, or null. */
  readonly character: PlayedCharacter | null;
  /** That character's book: its items, purse, slots and what is equipped. */
  readonly kept: Pick<StoredBook, 'items' | 'purse' | 'slots' | 'equipped'>;
  /** Their notes and pins, and the books they lie in. */
  readonly writings: Writings;
  readonly writingBooks: readonly string[];
  readonly worldMap: WorldMapFile | null;
  readonly quests: readonly BookQuest[];
  /** The character's statblock as drawn for them; undefined while it is read. */
  readonly drawn: DrawnStatblock | undefined;
  /** The last write of each of their devices, and what became of it. */
  readonly taken: StoredBook['taken'];
  /** How new a book is that reads so (`ToldCount.book`). */
  readonly at: (reading: string) => number;
}

/** What opens a player's book on their page: the book, and the statblock that follows it. */
export interface BookOpening {
  /** What the book holds, to compare with what it held when it was last sent. */
  readonly sent: SentBook;
  readonly book: Extract<BookMessage, { readonly t: 'book' }> & { readonly at: number };
  /** The statblock that follows the book, with its number; null where none follows, the character's note being read or no character played. */
  readonly statblock: DrawnStatblock | null;
}

/** A player's book as it is saved for the time no table is open: what opens it, with its world map, the party's inventory and what others share with them. */
export interface SavedOpening extends BookOpening {
  readonly worldMap: WorldMapFile | null;
  readonly party: Extract<PartyMessage, { readonly t: 'book-party' }>;
  readonly shared: BookSharedMessage;
}

/** The statblock message of a drawn statblock; `at`: that of the book it follows. */
export const statblockMessage = (drawn: DrawnStatblock, at?: number): Told<BookStatblockMessage> => ({ t: 'book-statblock', statblock: drawn.statblock, ...(at !== undefined && { at }) });

/** What a book reads as for its number: what the page and the saved book are drawn alike, so not the world map's form and the places of quests on it. */
function readingOf(book: PlayerBook, taken: StoredBook['taken'], statblock: DrawnStatblock | null): string {
  return JSON.stringify([{ ...book, worldMap: null, quests: book.quests.map((quest) => ({ ...quest, place: null })) }, taken ?? null, statblock?.statblock ?? null]);
}

/** The one place a player's book is put together, for the page that opens it and for the book saved for the time no table is open. */
export function bookOpening({ character, kept, writings, writingBooks, worldMap, quests, drawn, taken, at }: OpeningParts): BookOpening {
  const sent = sentOf(character, writingBooks, worldMap, quests, drawn);
  const { items, purse, slots, equipped } = kept;
  const book: PlayerBook = { character: character?.sheet ?? null, worldMap: worldMap?.map ?? null, items: items.map(itemForPlayers), ...writings, quests: sent.quests, purse, slots, equipped };
  const statblock = character !== null && drawn !== undefined ? drawn : null;
  return { sent, book: { t: 'book', book, ...(taken !== undefined && { taken }), at: at(readingOf(book, taken, statblock)) }, statblock };
}
