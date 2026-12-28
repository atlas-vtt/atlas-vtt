import { isBookId, MAX_BOOK_ITEMS, type BookItem } from './bookItems.ts';
import { bookLine, bookText, MAX_BOOK_TITLE, utf8Length } from './bookText.ts';
import { MAX_PLAYER_FRAME } from './relay.ts';
import { isRecord } from './shape.ts';
import { MAX_FIELD_TEXT } from './sheetValues.ts';

/** From this GM level on a player adds items to their character's inventory and to the party's. A GM below it leaves the messages unread. */
export const ITEM_ADD_GM_LEVEL = 21;

/** From this GM level on a player has more or fewer copies of an item at once: copies of one they carry (`of`), and several taken out together (`more`). */
export const ITEM_AMOUNT_GM_LEVEL = 21;

/** An item as a player writes it. Its rarity and its properties are the GM's to give. */
export interface NewBookItem {
  readonly name: string;
  readonly type: string | null;
  readonly price: string | null;
  readonly description: string | null;
}

/**
 * A player adds `count` copies of an item to their character's inventory (`book-item-add`) or to the
 * party's (`book-party-add`), as many as there is room for. The page makes `id`, and both sides count
 * the copies' ids up from it (`copyIds`): one that comes again finds its id there and adds nothing.
 * With `of`, in the character's inventory alone, they are copies of an item it holds, as the GM gave it: they read as
 * that one does, and `item` only says what it is called. Where that one is gone none is made.
 */
export interface ItemAddMessage {
  readonly t: 'book-item-add' | 'book-party-add';
  readonly id: string;
  readonly item: NewBookItem;
  readonly count: number;
  readonly of?: string;
}

/** A player takes an item out of their character's inventory, and the items of `more` with it. */
export interface ItemDeleteMessage {
  readonly t: 'book-item-delete';
  readonly id: string;
  readonly more?: readonly string[];
}

/** How many items one message takes out: as many as fit a player's frame. */
export const MAX_ITEMS_TAKEN = 100;

/** The items a player takes out. */
export const itemsTaken = ({ id, more = [] }: ItemDeleteMessage): readonly string[] => [id, ...more];

export const isItemAddType = (t: unknown): t is ItemAddMessage['t'] => t === 'book-item-add' || t === 'book-party-add';
export const isItemAdd = (message: { readonly t: string }): message is ItemAddMessage => isItemAddType(message.t);

/** The digits of an id the copies are counted in: more than an inventory holds. */
const COUNTED = 3;

/** The ids of `count` copies of the item `id` names, the first of them its own. */
export function copyIds(id: string, count: number): string[] {
  const start = Number.parseInt(id.slice(-COUNTED), 16);
  return Array.from({ length: count }, (_, copy) => `${id.slice(0, -COUNTED)}${((start + copy) % 16 ** COUNTED).toString(16).padStart(COUNTED, '0')}`);
}

/** A `[[link]]` or an embed, with the words it shows. */
const NOTE_LINK = /!?\[\[(?:[^[\]|\n]*\|)?([^[\]\n]*)\]\]/g;

/**
 * What a player writes into an item, as words alone: a link to a note is the words it shows. Links in the GM's items open notes for players, and
 * the party's items for all of them, so a player's words must never make one, whoever carries, copies or
 * posts the item later and whatever Atlas reads its file: every link, embed, footnote and definition
 * needs a square bracket, and every tag, and the marks a bestiary encodes links with, a `<`. Nothing is left either that begins a block of code,
 * which plugins run, or a comment, after which players would read nothing more.
 */
export function plainItemText(text: string): string {
  // The links first, since what follows holds for whatever stands together once they are gone
  return text.replace(NOTE_LINK, '$1').replaceAll('[', '(').replaceAll(']', ')').replaceAll('`', '\'').replace(/<(?![ =\d])/g, '‹').replace(/%{2,}/g, '%').replace(/~{3,}/g, '~~');
}

const plain = (value: unknown): unknown => (typeof value === 'string' ? plainItemText(value) : value);

/** A line that may be left out: null where nothing is written, undefined where it is malformed. */
function line(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  const read = bookLine(plain(bookLine(value, MAX_BOOK_TITLE, true)), MAX_BOOK_TITLE, true);
  return read === null ? undefined : read === '' ? null : read;
}

/** An item as a player wrote it, its words cleaned and plain (`plainItemText`); null for anything malformed, one without a name, and words that are too long. */
export function parseNewItem(value: unknown): NewBookItem | null {
  if (!isRecord(value)) return null;
  const [name, type, price] = [line(value.name), line(value.type), line(value.price)];
  const written = value.description ?? '';
  const description = bookText(plain(bookText(written, MAX_FIELD_TEXT)), MAX_FIELD_TEXT);
  if (name === null || name === undefined || type === undefined || price === undefined || description === null) return null;
  return { name, type, price, description: description === '' ? null : description };
}

/** An item a player adds as the GM reads it, cleaned; null for anything malformed, and for one of more bytes than a page sends (the relay counts the letters of a frame alone). */
export function parseItemAdd(value: Record<string, unknown>): ItemAddMessage | null {
  const { t, id, count, of } = value;
  const item = parseNewItem(value.item);
  if (!isItemAddType(t) || !isBookId(id) || (of !== undefined && (t !== 'book-item-add' || !isBookId(of))) || item === null || typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > MAX_BOOK_ITEMS || utf8Length(JSON.stringify(item)) > MAX_PLAYER_FRAME) return null;
  return { t, id, item, count, ...(of !== undefined && { of }) };
}

/** What a player takes out as the GM reads it; null for anything malformed, an item named twice and more than one message takes out. */
export function parseItemDelete({ id, more }: Record<string, unknown>): ItemDeleteMessage | null {
  if (!isBookId(id)) return null;
  if (more === undefined) return { t: 'book-item-delete', id };
  if (!Array.isArray(more) || more.length === 0 || more.length >= MAX_ITEMS_TAKEN || !more.every(isBookId) || new Set([id, ...more]).size !== more.length + 1) return null;
  return { t: 'book-item-delete', id, more };
}

/**
 * The copies a player's add comes to in an inventory that holds `held`, handed over `at`. Those of an item it holds
 * were handed over as that one was, so they stand where it stands in a list by time; none where it is not there.
 */
export function itemsAdded<T extends BookItem>({ id, item, count, of }: ItemAddMessage, at: number, held: readonly T[]): (T | BookItem)[] {
  const like: T | BookItem | undefined = of === undefined ? { id, ...item, rarity: null, tone: null, properties: [], at } : held.find((each) => each.id === of);
  return like === undefined ? [] : copyIds(id, count).map((copy) => ({ ...like, id: copy }));
}
