import { itemSize, MAX_BOOK_TITLE, MAX_ITEM_PROPERTIES, MAX_ITEM_TEXT, MAX_ITEM_VALUE, parseBookItem, type BookItem } from '../../protocol/index.ts';
import { lootForPlayers } from '../../../loot/lootForPlayers';
import { rarityTone } from '../../../loot/lootRarity';
import type { LootDraw } from '../../../loot/lootRoller';
import { clippedLine, clippedText } from './bookTexts.ts';

/** What an item is called whose name holds nothing a book shows. */
const UNNAMED = 'Unnamed item';

/**
 * A rolled item as a player's book holds it: its texts only, each shortened to what a book takes
 * (a long description is cut, not refused), markdown left as the text it is but without the comments
 * the GM wrote for themselves (`%% … %%`, `<!-- … -->`), which reading view never shows. The note it
 * came from and the base it was rolled on are the GM's and never part of it. Null when it cannot be told.
 */
export function bookItemOf(draw: LootDraw, id: string, at: number): BookItem | null {
  const shown = lootForPlayers(draw);
  return parseBookItem({
    id,
    at,
    name: clippedLine(shown.name, MAX_BOOK_TITLE) ?? UNNAMED,
    type: clippedLine(shown.type, MAX_BOOK_TITLE),
    rarity: clippedLine(shown.rarity, MAX_BOOK_TITLE),
    tone: draw.tone ?? rarityTone(shown.rarity) ?? null,
    price: clippedLine(shown.price, MAX_BOOK_TITLE),
    description: clippedText(shown.description, MAX_ITEM_TEXT),
    properties: shown.properties.flatMap((property) => {
      const label = clippedLine(property.label, MAX_BOOK_TITLE);
      const value = clippedLine(property.value, MAX_ITEM_VALUE);
      return label === null || value === null ? [] : [{ label, value }];
    }).slice(0, MAX_ITEM_PROPERTIES),
  });
}

const readItems = new WeakMap<BookItem, BookItem>();

/**
 * An item of a book as it leaves for a player, read again as one that is handed out now (`bookItemOf`): a book an older
 * Atlas wrote holds items with the GM's comments in them. The book itself keeps them, and who of the players wrote an item.
 */
export function itemForPlayers(item: BookItem): BookItem {
  let shown = readItems.get(item);
  if (shown === undefined) {
    const { id, at, name, type, rarity, tone, price, description, properties } = item;
    const draw: LootDraw = {
      id, notePath: '', source: [], name, properties: properties.map((property) => ({ id, ...property })),
      ...(type !== null && { type }), ...(rarity !== null && { rarity }), ...(tone !== null && { tone }), ...(price !== null && { price }), ...(description !== null && { description }),
    };
    shown = bookItemOf(draw, id, at) ?? { ...item, name: UNNAMED, type: null, rarity: null, price: null, description: null, properties: [] };
    readItems.set(item, shown);
  }
  return shown;
}

/** The most room (`itemSize`) the items of one message take, well below the relay's frame (`MAX_GM_FRAME`), over which it cuts the GM off. */
export const MAX_SENT_ITEMS = 240 * 1024;

/** An item as its line shows it, without what its card says. */
const lineAlone = (item: BookItem): BookItem => ({ ...item, description: null, properties: [] });

/**
 * The items of an inventory as they leave for players, never more than `most` in all: players fill none so
 * far (`roomFor`), a GM may. Every item is among them; those whose text has no room any more, the first
 * first, go without it.
 */
export function itemsForPlayers(items: readonly BookItem[], most = MAX_SENT_ITEMS): BookItem[] {
  const shown = items.map(itemForPlayers);
  let left = most - shown.reduce((sum, item) => sum + itemSize(item), 0);
  if (left >= 0) return shown;
  return shown.map((item) => {
    if (left >= 0) return item;
    const line = lineAlone(item);
    left += itemSize(item) - itemSize(line);
    return line;
  });
}
