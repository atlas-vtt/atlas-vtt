import {
  DEFAULT_BOOK_SLOTS, editedPurse, isRecord, itemsTaken, MAX_BOOK_ITEMS, MAX_BOOK_NOTES, MAX_BOOK_PINS, mayEquip, parseBookItem, parseBookNote, parseBookPin, parseBookSlots, parseEquipped, parsePurse, parseTakenWrites, PLAYER_ID_PATTERN, settledEquipped, withEquipped, withoutItem,
  type BookAbilityMessage, type BookFieldMessage, type BookItem, type BookListMessage, type BookNote, type BookNoteDraft, type BookPin, type BookRefillMessage, type BookResourceMessage, type BookSlots, type Equipped, type ItemAddMessage, type PartyMove, type PlayerBookMessage, type PurseRow, type TakenWrites, type WritingShare,
} from '../../protocol/index.ts';

/** An item as the GM keeps it: what players read of it, and who of them wrote it. */
export interface StoredItem extends BookItem {
  /** The player who wrote it, by their id; unset for one of the GM's. It is for the GM alone (`itemForPlayers`), and its words name no links (`tableBook`). */
  readonly by?: string;
}

/**
 * What the GM keeps of one character's book. Its sheet is read from the scene, the world map and the
 * quests from the campaign being played, each time; a player's notes on a quest name it by its id.
 */
export interface StoredBook {
  readonly items: readonly StoredItem[];
  readonly notes: readonly BookNote[];
  readonly pins: readonly BookPin[];
  readonly purse: readonly PurseRow[];
  /** The player's slots and what lies in them: only items of this book, only in slots it shows. */
  readonly slots: BookSlots;
  readonly equipped: readonly Equipped[];
  /** In a player's own book: the last write of each of their devices and what became of it, whichever book it went into (`PlayerWrites`). */
  readonly taken?: TakenWrites;
}

/**
 * The books as an older Atlas kept them in the companion's data: by collection id (`NO_COLLECTION`
 * for a scene outside every collection), then by character, which was its token's artwork path.
 * They are carried over into the campaign's books file (`bookMigration.ts`).
 */
export type BookData = Readonly<Record<string, Readonly<Record<string, StoredBook>>>>;

/** The collection of a scene that lies in none. */
export const NO_COLLECTION = '';

export const EMPTY_BOOK: StoredBook = { items: [], notes: [], pins: [], purse: [], slots: DEFAULT_BOOK_SLOTS, equipped: [] };

/** The longest collection id or character key read back. */
const MAX_KEY = 1000;

interface Entry {
  readonly id: string;
}

/** The list with `entry` in place of the one of its id, else at its end; null once the list is full. */
function put<T extends Entry>(list: readonly T[], entry: T, max: number): readonly T[] | null {
  if (list.some((known) => known.id === entry.id)) return list.map((known) => (known.id === entry.id ? entry : known));
  return list.length >= max ? null : [...list, entry];
}

/** The note with its text as the player wrote it now; where it is filed and whom it is shared with stay. */
function withText(book: StoredBook, draft: BookNoteDraft, now: number): BookNote {
  const { quest: _quest, ...held } = book.notes.find((note) => note.id === draft.id) ?? {};
  return { ...held, ...draft, at: now };
}

/** The pin as the player wrote it now, shared as it was. */
function withPin(book: StoredBook, pin: BookPin): BookPin {
  const { shared: _sent, ...written } = pin;
  const shared = book.pins.find((held) => held.id === pin.id)?.shared;
  return { ...written, ...(shared !== undefined && { shared }) };
}

/** The entry shared with `share`, or with nobody. */
function sharedWith<T extends { readonly shared?: WritingShare }>(entry: T, share: WritingShare | null): T {
  const { shared: _was, ...rest } = entry;
  return { ...rest, ...(share !== null && { shared: share }) } as T;
}

const changed = <T extends Entry>(list: readonly T[], id: string, change: (entry: T) => T): readonly T[] => list.map((entry) => (entry.id === id ? change(entry) : entry));

const without = <T extends Entry>(list: readonly T[], id: string): readonly T[] => list.filter((entry) => entry.id !== id);

/** A note may name a quest the book is sent, or the one it named already (the quest may be gone since). */
function mayNameQuest(book: StoredBook, quests: ReadonlySet<string>, note: { readonly id: string; readonly quest?: string }): boolean {
  if (note.quest === undefined) return true;
  return quests.has(note.quest) || book.notes.some((held) => held.id === note.id && held.quest === note.quest);
}

/** A message added to the protocol and not handled here: refused, never written (and a type error until it is handled). */
function unhandled(_message: never): null {
  return null;
}

/** What a player writes into the book itself; their resources, their statblock and the items they add (`playerItems.ts`) are written elsewhere. */
export type ShelfMessage = Exclude<PlayerBookMessage, BookResourceMessage | BookFieldMessage | BookAbilityMessage | BookListMessage | BookRefillMessage | PartyMove | ItemAddMessage>;

/**
 * A book after what its player wrote, as the protocol's parser cleaned it: a note or pin is put in
 * place of the one of its id or added (a note on a quest only on a quest in `quests`, the ids of
 * those the book is sent), a deletion of a note or pin takes one away (none is no error), as what is
 * filed, ordered or shared is passed over where the book does not hold it, items are
 * taken out as far as the book holds them (each leaves its slot), the purse is changed as the player
 * changed it, or replaced whole by an older page's. A note is stamped with `now`, the GM's clock. An
 * item goes into a slot only where the book holds it and shows the slot; slots are replaced whole, and an item whose slot went is back
 * in the bag. Null when the book takes no more, or not this, and for any message it does not know.
 */
export function applyBookMessage(book: StoredBook, message: ShelfMessage, now: number, quests: ReadonlySet<string>): StoredBook | null {
  switch (message.t) {
    case 'book-item-delete':
      return withoutItem(book, ...itemsTaken(message));
    case 'book-note': {
      if (!mayNameQuest(book, quests, message.note)) return null;
      const notes = put(book.notes, withText(book, message.note, now), MAX_BOOK_NOTES);
      return notes === null ? null : { ...book, notes };
    }
    case 'book-note-delete':
      return { ...book, notes: without(book.notes, message.id) };
    case 'book-pin': {
      const pins = put(book.pins, withPin(book, message.pin), MAX_BOOK_PINS);
      return pins === null ? null : { ...book, pins };
    }
    case 'book-pin-delete':
      return { ...book, pins: without(book.pins, message.id) };
    case 'book-note-file':
      return { ...book, notes: changed(book.notes, message.id, ({ folder: _was, ...note }) => ({ ...note, ...(message.folder !== null && { folder: message.folder }) })) };
    case 'book-note-order': {
      const places = new Map(message.ids.map((id, place) => [id, place]));
      return { ...book, notes: book.notes.map((note) => (places.has(note.id) ? { ...note, place: places.get(note.id)! } : note)) };
    }
    case 'book-share':
      return message.kind === 'note' ? { ...book, notes: changed(book.notes, message.id, (note) => sharedWith(note, message.with)) } : { ...book, pins: changed(book.pins, message.id, (pin) => sharedWith(pin, message.with)) };
    case 'book-purse': {
      const purse = message.from === undefined ? message.purse : editedPurse(book.purse, message.from, message.purse);
      return purse === null ? null : { ...book, purse };
    }
    case 'book-equip':
      return mayEquip(book, message.item, message.slot) ? { ...book, equipped: withEquipped(book.equipped, message.item, message.slot) } : null;
    case 'book-slots':
      return { ...book, slots: message.slots, equipped: settledEquipped(book.equipped, message.slots, book.items) };
    default:
      return unhandled(message);
  }
}

export function isEmptyBook(book: StoredBook): boolean {
  return book.items.length + book.notes.length + book.pins.length + book.purse.length + book.slots.hidden.length + book.slots.own.length + (book.taken?.length ?? 0) === 0;
}

/** The entries of a stored list that are well-formed, each id once, the last `max` of them. */
function readList<T extends Entry>(value: unknown, max: number, parse: (entry: unknown) => T | null): T[] {
  const read = new Map<string, T>();
  for (const entry of Array.isArray(value) ? value : []) {
    const parsed = parse(entry);
    if (parsed !== null) read.set(parsed.id, parsed);
  }
  return [...read.values()].slice(-max);
}

/** An item as stored, with who wrote it. */
function readItem(value: unknown): StoredItem | null {
  const item = parseBookItem(value);
  const by = isRecord(value) ? value.by : undefined;
  return item !== null && typeof by === 'string' && PLAYER_ID_PATTERN.test(by) ? { ...item, by } : item;
}

/** A stored book, each part read through the protocol's parsers; null for a value that is no book. */
export function readStoredBook(value: unknown): StoredBook | null {
  if (!isRecord(value)) return null;
  const items = readList(value.items, MAX_BOOK_ITEMS, readItem);
  const slots = parseBookSlots(value.slots) ?? DEFAULT_BOOK_SLOTS;
  const taken = parseTakenWrites(value.taken);
  return {
    items,
    notes: readList(value.notes, MAX_BOOK_NOTES, parseBookNote),
    // Pins of the kinds an older Atlas offered are read as the kinds that took their place, so every pin is kept.
    pins: readList(value.pins, MAX_BOOK_PINS, parseBookPin),
    purse: parsePurse(value.purse) ?? [],
    slots,
    equipped: settledEquipped(parseEquipped(value.equipped) ?? [], slots, items),
    ...(taken.length > 0 && { taken }),
  };
}

/**
 * The books read from the companion's data, each part through the protocol's own parsers: an entry
 * that is malformed is dropped and the rest of its book kept, a purse that is malformed is empty,
 * slots that are malformed are the defaults, and what was equipped malformed lies in the bag.
 */
export function readBooks(data: unknown): BookData {
  const collections: [string, Record<string, StoredBook>][] = [];
  for (const [collection, characters] of Object.entries(isRecord(data) ? data : {})) {
    if (collection.length > MAX_KEY || !isRecord(characters)) continue;
    const books = Object.entries(characters).flatMap(([key, value]): [string, StoredBook][] => {
      const book = key === '' || key.length > MAX_KEY ? null : readStoredBook(value);
      return book === null || isEmptyBook(book) ? [] : [[key, book]];
    });
    if (books.length > 0) collections.push([collection, Object.fromEntries(books)]);
  }
  return Object.fromEntries(collections);
}
