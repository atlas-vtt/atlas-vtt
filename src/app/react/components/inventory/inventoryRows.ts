import { itemStacks, shownSlots, type BookItem, type DefaultSlot, type ItemStack } from '../../../online/protocol/index';
import type { StoredBook } from '../../../online/gm/book/bookStore';
import { t } from '../../../i18n';

/** An item in its slot. */
export interface WornRow {
  readonly slot: string;
  readonly item: BookItem;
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
export function carriedStacks(book: StoredBook): ItemStack[] {
  const worn = new Set(book.equipped.map(({ item }) => item));
  return itemStacks(book.items.filter(({ id }) => !worn.has(id))).sort((a, b) => a.item.name.localeCompare(b.item.name));
}

/** The names systems give what an item weighs. */
const WEIGHT = /^(weight|wt\.?|bulk|load|encumbrance|gewicht|poids|peso|вес|重量|负重)$/i;

/** What an item weighs, where it says so. */
export const weightOf = (item: BookItem): string | null => item.properties.find(({ label }) => WEIGHT.test(label.trim()))?.value ?? null;
