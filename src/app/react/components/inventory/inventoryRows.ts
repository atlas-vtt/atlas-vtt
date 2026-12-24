import { itemStacks, shownSlots, type BookItem, type DefaultSlot, type ItemStack } from '../../../online/protocol/index';
import type { StoredBook, StoredItem } from '../../../online/gm/book/bookStore';
import { formatList, t } from '../../../i18n';

/** Copies of an item as the GM keeps them. */
export type HeldStack = ItemStack<StoredItem>;

/** An item in its slot. */
export interface WornRow {
  readonly slot: string;
  readonly item: StoredItem;
}

const slotName = (slot: { readonly id: string; readonly name: string; readonly own: boolean }): string => (slot.own ? slot.name : t(`inventory.slot.${slot.id as DefaultSlot}`));

/** What is worn, in the order the player's slots stand. */
export function wornRows(book: StoredBook): WornRow[] {
  return shownSlots(book.slots).flatMap((slot) => {
    const worn = book.equipped.find((entry) => entry.slot === slot.id)?.item;
    const item = book.items.find(({ id }) => id === worn);
    return item === undefined ? [] : [{ slot: slotName(slot), item }];
  });
}

/** What is carried and not worn, copies counted together, by name. */
export function carriedStacks(book: StoredBook): HeldStack[] {
  const worn = new Set(book.equipped.map(({ item }) => item));
  return itemStacks(book.items.filter(({ id }) => !worn.has(id))).sort((a, b) => a.item.name.localeCompare(b.item.name));
}

/** The names systems give what an item weighs. */
const WEIGHT = /^(weight|wt\.?|bulk|load|encumbrance|gewicht|poids|peso|вес|重量|负重)$/i;

/** What an item weighs, where it says so. */
export const weightOf = (item: BookItem): string | null => item.properties.find(({ label }) => WEIGHT.test(label.trim()))?.value ?? null;

/** Who of the players added what a stack counts, as the GM reads it; null where all of it is the GM's. A player who is gone from the campaign has no name. */
export function addedText(book: StoredBook, { ids }: HeldStack, players: readonly { readonly id: string; readonly name: string }[]): string | null {
  const by = new Set(book.items.flatMap((item) => (item.by !== undefined && ids.includes(item.id) ? [item.by] : [])));
  if (by.size === 0) return null;
  const names = players.flatMap(({ id, name }) => (by.has(id) ? [name] : []));
  return names.length === 0 ? t('inventory.addedByPlayer') : t('inventory.addedBy', { names: formatList(names) });
}
