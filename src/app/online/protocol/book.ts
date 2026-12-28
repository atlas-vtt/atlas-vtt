import { parseBookCharacter, parseBookResourceMessage, type BookCharacter, type BookResourceMessage } from './bookCharacter.ts';
import { distinct, isBookId, MAX_BOOK_ITEMS, parseBookItem, parseList, parsePurse, type BookItem, type PurseRow } from './bookItems.ts';
import { MAX_BOOK_PINS, parseBookPin, type BookPin, type BookQuest } from './bookMap.ts';
import {
  isFilingType, MAX_BOOK_NOTES, parseBookNote, parseBookNoteDraft, parseBookShared, parseFiling, type BookNote, type BookNoteDraft, type BookSharedMessage, type FilingMessage,
} from './bookNotes.ts';
import { isItemAddType, parseItemAdd, parseItemDelete, type ItemAddMessage, type ItemDeleteMessage } from './bookNewItem.ts';
import { isPartyMessageType, isPartyMoveType, parsePartyMessage, parsePartyMove, type PartyMessage, type PartyMove } from './bookParty.ts';
import { isBookPartType, parseBookPart, parseQuests, parseWorldMap, type BookPartMessage, type BookWorldMap } from './bookParts.ts';
import { parseBookRestAnswer, parseBookRestCall, type BookRestAnswer, type BookRestCall } from './bookRest.ts';
import { DEFAULT_BOOK_SLOTS, parseBookSlots, parseEquipped, parseSlotMessage, settledEquipped, type BookSlots, type Equipped, type SlotMessage } from './bookSlots.ts';
import { parseBookStatblock, type BookStatblockMessage } from './bookStatblock.ts';
import {
  parseBookAbilityMessage, parseBookFieldMessage, parseBookListMessage, parseBookRefillMessage, type BookAbilityMessage, type BookFieldMessage, type BookListMessage, type BookRefillMessage,
} from './bookStatblockEdits.ts';
import { parseBookTaken, parseTakenWrites, type BookTaken, type TakenWrites } from './bookTaken.ts';
import { withAt, type Told } from './bookTold.ts';
import { MAX_SCENE_ID } from './moves.ts';
import { isRecord } from './shape.ts';
import { TOKEN_ID_PATTERN } from './tokens.ts';

export * from './bookAbilities.ts';
export * from './bookCharacter.ts';
export { BOOK_ID_PATTERN, ITEM_TONES, itemStacks, MAX_BOOK_ITEMS, MAX_COIN_NAME, MAX_INVENTORY_BYTES, MAX_ITEM_PROPERTIES, MAX_ITEM_TEXT, MAX_ITEM_VALUE, MAX_PURSE_ROWS, OLD_MAX_PURSE_ROWS, parseBookItem, parsePurse, PURSE_ROWS_GM_LEVEL, roomFor, roomIn, type BookItem, type ItemStack, type ItemTone, type PurseRow } from './bookItems.ts';
export * from './bookLevels.ts';
export * from './bookMap.ts';
export * from './bookNewItem.ts';
export * from './bookNotes.ts';
export * from './bookParts.ts';
export * from './bookParty.ts';
export * from './bookPurse.ts';
export * from './bookVeil.ts';
export * from './bookRest.ts';
export * from './bookStatblock.ts';
export * from './bookStatblockEdits.ts';
export * from './bookStatblockFields.ts';
export * from './bookTaken.ts';
export * from './bookTold.ts';
export * from './bookWriteBase.ts';
export * from './writingShare.ts';
export * from './questText.ts';
export * from './sheetCounters.ts';
export * from './sheetLayout.ts';
export * from './sheetReferences.ts';
export * from './sheetValues.ts';

/**
 * From this GM level on a player may take an item out of their character's book (`book-item-delete`):
 * the GM keeps the book without it, where the book holds it. A GM below it leaves the message unread.
 */
export const ITEM_REMOVAL_GM_LEVEL = 8;

/** Everything one player's pages besides the table show. Without a character only the world map is there. */
export interface PlayerBook {
  readonly character: BookCharacter | null;
  readonly worldMap: BookWorldMap | null;
  readonly items: readonly BookItem[];
  readonly notes: readonly BookNote[];
  readonly pins: readonly BookPin[];
  /** The quests the GM gave the character, in the GM's order; a GM that gives none sends none. */
  readonly quests: readonly BookQuest[];
  readonly purse: readonly PurseRow[];
  /** The player's slots, and which item lies in which; a GM that knows no slots sends neither (the defaults, nothing equipped). */
  readonly slots: BookSlots;
  readonly equipped: readonly Equipped[];
}

/**
 * Sent to one player: their book whole, the character alone once only it changed, an item just
 * handed over, their character's statblock, another part alone (`BookPartMessage`), the party's
 * inventory (`PartyMessage`), what others share (`BookSharedMessage`), or the GM's answer to a
 * numbered write (`BookTaken`) or their rest request. Those that change what the page holds of the
 * book say how new that is (`Told`).
 */
export type BookMessage =
  /** `taken`: the last write of each of the player's devices, and what became of it. */
  | Told<{ readonly t: 'book'; readonly book: PlayerBook; readonly taken?: TakenWrites }>
  | Told<{ readonly t: 'book-sheet'; readonly character: BookCharacter | null }>
  | Told<{ readonly t: 'book-item'; readonly item: BookItem }>
  | Told<BookStatblockMessage>
  | Told<BookPartMessage>
  | Told<PartyMessage>
  | BookSharedMessage
  | Told<BookTaken>
  | BookRestAnswer | BookRestCall;

/**
 * What a player writes into their own book. The GM keeps it and answers a refused one with the whole
 * book. A purse written with `from`, what the page showed when it was edited, is a change against that
 * (`editedPurse`), and the GM answers with the bag where the purse was another by then; without it, as
 * an older page sends it, it takes the purse's place.
 */
export type PlayerBookMessage =
  | ItemAddMessage
  | ItemDeleteMessage
  | { readonly t: 'book-note'; readonly note: BookNoteDraft }
  | { readonly t: 'book-note-delete'; readonly id: string }
  | { readonly t: 'book-pin'; readonly pin: BookPin }
  | { readonly t: 'book-pin-delete'; readonly id: string }
  | { readonly t: 'book-purse'; readonly purse: readonly PurseRow[]; readonly from?: readonly PurseRow[] }
  | FilingMessage
  | BookResourceMessage
  | BookFieldMessage
  | BookAbilityMessage
  | BookListMessage
  | BookRefillMessage
  | PartyMove
  | SlotMessage;

/**
 * The token a player acts with (the one picked in the token menu or selected on the map): one of
 * their own in the shared scene, by the id the token list names it by. Their book follows it: the GM
 * makes that token's character theirs, sheet, items, notes and purse. A choice stays until the next;
 * a token that is not theirs is passed over, and a GM that does not know the message leaves it unread.
 */
export interface BookTokenMessage {
  readonly t: 'book-token';
  readonly scene: string;
  readonly token: string;
}

const GM_TYPES: readonly unknown[] = ['book', 'book-sheet', 'book-item', 'book-statblock', 'book-map', 'book-quests', 'book-rest-answer', 'book-rest-call', 'book-shared', 'book-taken'];
const PLAYER_TYPES: readonly unknown[] = ['book-item-delete', 'book-note', 'book-note-delete', 'book-pin', 'book-pin-delete', 'book-purse', 'book-resource', 'book-field', 'book-ability', 'book-list', 'book-refill', 'book-equip', 'book-slots'];

export const isBookType = (t: unknown): t is BookMessage['t'] => GM_TYPES.includes(t) || isPartyMessageType(t);
export const isPlayerBookType = (t: unknown): t is PlayerBookMessage['t'] => PLAYER_TYPES.includes(t) || isPartyMoveType(t) || isItemAddType(t) || isFilingType(t);

export function parsePlayerBook(value: unknown): PlayerBook | null {
  if (!isRecord(value)) return null;
  const character = parseBookCharacter(value.character);
  const worldMap = parseWorldMap(value.worldMap);
  const items = distinct(parseList(value.items, MAX_BOOK_ITEMS, parseBookItem));
  const notes = distinct(parseList(value.notes, MAX_BOOK_NOTES, parseBookNote));
  const pins = distinct(parseList(value.pins, MAX_BOOK_PINS, parseBookPin));
  const quests = parseQuests(value.quests);
  const purse = parsePurse(value.purse);
  const slots = value.slots === undefined ? DEFAULT_BOOK_SLOTS : parseBookSlots(value.slots);
  const equipped = value.equipped === undefined ? [] : parseEquipped(value.equipped);
  if (character === undefined || worldMap === undefined || items === null || notes === null || pins === null || quests === null || purse === null || slots === null || equipped === null) return null;
  return { character, worldMap, items, notes, pins, quests, purse, slots, equipped: settledEquipped(equipped, slots, items) };
}

/** A book message as the page reads it, with how new it is where it says that (`Told`), or null for anything malformed. */
export function parseBookMessage(value: Record<string, unknown>): BookMessage | null {
  const message = bookMessageOf(value);
  return message === null ? null : withAt(message, value);
}

function bookMessageOf(value: Record<string, unknown>): BookMessage | null {
  if (value.t === 'book') {
    const book = parsePlayerBook(value.book);
    return book === null ? null : { t: 'book', book, ...(value.taken !== undefined && { taken: parseTakenWrites(value.taken) }) };
  }
  if (value.t === 'book-sheet') {
    const character = parseBookCharacter(value.character);
    return character === undefined ? null : { t: 'book-sheet', character };
  }
  if (value.t === 'book-statblock') {
    const statblock = parseBookStatblock(value.statblock);
    return statblock === undefined ? null : { t: 'book-statblock', statblock };
  }
  if (isBookPartType(value.t)) return parseBookPart(value);
  if (isPartyMessageType(value.t)) return parsePartyMessage(value);
  if (value.t === 'book-shared') return parseBookShared(value);
  if (value.t === 'book-taken') return parseBookTaken(value);
  if (value.t === 'book-rest-answer') return parseBookRestAnswer(value);
  if (value.t === 'book-rest-call') return parseBookRestCall(value);
  const item = value.t === 'book-item' ? parseBookItem(value.item) : null;
  return item === null ? null : { t: 'book-item', item };
}

/** The token a player's book follows as the GM reads it, or null when it is malformed. */
export function parseBookTokenMessage(value: Record<string, unknown>): BookTokenMessage | null {
  const { scene, token } = value;
  if (typeof scene !== 'string' || scene.length > MAX_SCENE_ID || typeof token !== 'string' || !TOKEN_ID_PATTERN.test(token)) return null;
  return { t: 'book-token', scene, token };
}

/** What a player wrote into their book as the GM reads it, cleaned; null for anything malformed. */
export function parsePlayerBookMessage(value: Record<string, unknown>): PlayerBookMessage | null {
  switch (value.t) {
    case 'book-note': {
      const note = parseBookNoteDraft(value.note);
      return note === null ? null : { t: 'book-note', note };
    }
    case 'book-pin': {
      const pin = parseBookPin(value.pin);
      return pin === null ? null : { t: 'book-pin', pin };
    }
    case 'book-item-add':
    case 'book-party-add':
      return parseItemAdd(value);
    case 'book-item-delete':
      return parseItemDelete(value);
    case 'book-note-delete':
    case 'book-pin-delete':
      return isBookId(value.id) ? { t: value.t, id: value.id } : null;
    case 'book-purse': {
      const purse = parsePurse(value.purse);
      const from = value.from === undefined ? undefined : parsePurse(value.from);
      return purse === null || from === null ? null : { t: 'book-purse', purse, ...(from !== undefined && { from }) };
    }
    case 'book-resource':
      return parseBookResourceMessage(value);
    case 'book-field':
      return parseBookFieldMessage(value);
    case 'book-ability':
      return parseBookAbilityMessage(value);
    case 'book-list':
      return parseBookListMessage(value);
    case 'book-refill':
      return parseBookRefillMessage(value);
    case 'book-equip':
    case 'book-slots':
      return parseSlotMessage(value);
    case 'book-note-file':
    case 'book-note-order':
    case 'book-share':
      return parseFiling(value);
    case 'book-party-give':
    case 'book-party-take':
    case 'book-party-coins':
      return parsePartyMove(value);
    default:
      return null;
  }
}
