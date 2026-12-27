import { bookLine, bookText, MAX_BOOK_TITLE, utf8Length } from './bookText.ts';
import { isRecord } from './shape.ts';
import { MAX_TOKEN_VALUE } from './tokenUI.ts';

/** The most items one inventory holds, a character's or the party's. */
export const MAX_BOOK_ITEMS = 200;
/** The most currencies in a purse. An edit names a purse twice (`book-purse`), and a player's frame must hold both. */
export const MAX_PURSE_ROWS = 20;
/** The most currencies an Atlas below `PURSE_ROWS_GM_LEVEL` reads: a longer purse is no purse to it. */
export const OLD_MAX_PURSE_ROWS = 6;
/** The least GM level that reads a purse of `MAX_PURSE_ROWS`. */
export const PURSE_ROWS_GM_LEVEL = 21;
/**
 * What players may fill an inventory with, in bytes of UTF-8: after every change the party's goes to all of
 * them whole, so its size is what a coin costs the GM's line.
 */
export const MAX_INVENTORY_BYTES = 200 * 1024;
/** The longest texts of an item, in characters. */
export const MAX_ITEM_TEXT = 4000;
export const MAX_ITEM_PROPERTIES = 16;
export const MAX_ITEM_VALUE = 200;
export const MAX_COIN_NAME = 24;
/** An item's, note's or pin's id: 96 random bits in hex, made by whoever made the thing. */
export const BOOK_ID_PATTERN = /^[0-9a-f]{24}$/;
/** The ladder an item's rarity is coloured by; null for a rarity outside it. */
export const ITEM_TONES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
export type ItemTone = (typeof ITEM_TONES)[number];

/** An item the GM handed over or a player added, as text only. `at` is the GM's clock when it was given. */
export interface BookItem {
  readonly id: string;
  readonly name: string;
  readonly type: string | null;
  readonly rarity: string | null;
  readonly tone: ItemTone | null;
  readonly price: string | null;
  readonly description: string | null;
  readonly properties: readonly { readonly label: string; readonly value: string }[];
  readonly at: number;
}

/** One kind of coin and how many of it the character carries. */
export interface PurseRow {
  readonly name: string;
  readonly amount: number;
}

export const isBookId = (value: unknown): value is string => typeof value === 'string' && BOOK_ID_PATTERN.test(value);
export const isBookTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** A list of at most `max` entries, each parsed; null where one is malformed. */
export function parseList<T>(value: unknown, max: number, parse: (entry: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const parsed: T[] = [];
  for (const entry of value) {
    const item = parse(entry);
    if (item === null) return null;
    parsed.push(item);
  }
  return parsed;
}

/** Entries with ids, each id once. */
export function distinct<T extends { readonly id: string }>(entries: T[] | null): T[] | null {
  return entries !== null && new Set(entries.map((entry) => entry.id)).size === entries.length ? entries : null;
}

/** A line that may be missing: null when it is, undefined when it is malformed. */
function optionalLine(value: unknown, max: number): string | null | undefined {
  if (value === null) return null;
  return bookLine(value, max) ?? undefined;
}

function parseProperty(value: unknown): { label: string; value: string } | null {
  if (!isRecord(value)) return null;
  const label = bookLine(value.label, MAX_BOOK_TITLE);
  const text = bookLine(value.value, MAX_ITEM_VALUE);
  return label === null || text === null ? null : { label, value: text };
}

export function parseBookItem(value: unknown): BookItem | null {
  if (!isRecord(value) || !isBookId(value.id) || !isBookTime(value.at)) return null;
  const name = bookLine(value.name, MAX_BOOK_TITLE);
  const type = optionalLine(value.type, MAX_BOOK_TITLE);
  const rarity = optionalLine(value.rarity, MAX_BOOK_TITLE);
  const price = optionalLine(value.price, MAX_BOOK_TITLE);
  const description = value.description === null ? null : bookText(value.description, MAX_ITEM_TEXT);
  const properties = parseList(value.properties, MAX_ITEM_PROPERTIES, parseProperty);
  const tone = value.tone === null || (ITEM_TONES as readonly unknown[]).includes(value.tone) ? (value.tone as ItemTone | null) : undefined;
  if (name === null || type === undefined || rarity === undefined || price === undefined || tone === undefined || properties === null) return null;
  if (description === null && value.description !== null) return null;
  return { id: value.id, name, type, rarity, tone, price, description, properties, at: value.at };
}

const sizes = new WeakMap<BookItem, number>();

/** The bytes of what an item says, as it is sent. */
function itemBytes(item: BookItem): number {
  const known = sizes.get(item);
  if (known !== undefined) return known;
  const bytes = utf8Length(reading(item));
  sizes.set(item, bytes);
  return bytes;
}

/**
 * How many of `coming` a player may put into an inventory that holds `items`, both as players read them: no
 * more than it holds in number, and none once what it says takes `MAX_INVENTORY_BYTES`. So whether there is
 * room is the inventory's alone to say, whatever comes, and page and GM say the same. The GM puts in more.
 */
export function roomFor(items: readonly BookItem[], coming: readonly BookItem[]): number {
  let bytes = items.reduce((sum, item) => sum + itemBytes(item), 0);
  const most = Math.min(coming.length, Math.max(0, MAX_BOOK_ITEMS - items.length));
  for (let count = 0; count < most; count += 1) {
    if (bytes >= MAX_INVENTORY_BYTES) return count;
    bytes += itemBytes(coming[count]!);
  }
  return most;
}

/** How many items more an inventory has places for; none while it is full for players (`roomFor`). */
export const roomIn = (items: readonly BookItem[]): number => (items.reduce((sum, item) => sum + itemBytes(item), 0) >= MAX_INVENTORY_BYTES ? 0 : Math.max(0, MAX_BOOK_ITEMS - items.length));

function parsePurseRow(value: unknown): PurseRow | null {
  if (!isRecord(value) || typeof value.amount !== 'number' || !Number.isInteger(value.amount) || value.amount < 0 || value.amount > MAX_TOKEN_VALUE) return null;
  const name = bookLine(value.name, MAX_COIN_NAME);
  return name === null ? null : { name, amount: value.amount };
}

export function parsePurse(value: unknown): PurseRow[] | null {
  return parseList(value, MAX_PURSE_ROWS, parsePurseRow);
}

/** Copies of one item that read alike, by their ids: an inventory holds every copy as an item of its own. */
export interface ItemStack<T extends BookItem = BookItem> {
  /** The copy the stack is shown by, the first of them. */
  readonly item: T;
  readonly ids: readonly string[];
}

/** What an item says, whichever copy of it says it. */
const reading = ({ name, type, rarity, tone, price, description, properties }: BookItem): string => JSON.stringify([name, type, rarity, tone, price, description, properties]);

/**
 * The items with their copies counted together, each where its first copy stands. An item of `apart`
 * (one that is worn) is never counted with another; those of `moving` (under way to the other
 * inventory) are counted together, apart from the copies that stay.
 */
export function itemStacks<T extends BookItem>(items: readonly T[], apart: ReadonlySet<string> = new Set(), moving: ReadonlySet<string> = new Set()): ItemStack<T>[] {
  const stacks = new Map<string, { item: T; ids: string[] }>();
  for (const item of items) {
    const key = apart.has(item.id) ? item.id : `${moving.has(item.id) ? 'moving' : ''}${reading(item)}`;
    const stack = stacks.get(key);
    if (stack === undefined) stacks.set(key, { item, ids: [item.id] });
    else stack.ids.push(item.id);
  }
  return [...stacks.values()];
}
