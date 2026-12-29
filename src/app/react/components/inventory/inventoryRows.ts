import { ITEM_TONES, itemStacks, shownSlots, type BookItem, type DefaultSlot, type ItemStack, type ItemTone } from '../../../online/protocol/index';
import type { StoredBook, StoredItem } from '../../../online/gm/book/bookStore';
import { rarityTone } from '../../../loot/lootRarity';
import { formatList, t } from '../../../i18n';

/** Copies of an item as the GM keeps them. */
export type HeldStack = ItemStack<StoredItem>;

/** A slot of the character's, and what is worn in it. */
export interface WornSlot {
  readonly id: string;
  readonly name: string;
  readonly item: StoredItem | null;
}

/** A row of the list: what is worn in a slot, or copies of an item carried. */
export interface InventoryRow {
  readonly stack: HeldStack;
  /** The name of the slot it is worn in; null for what is carried. */
  readonly slot: string | null;
}

const slotName = (slot: { readonly id: string; readonly name: string; readonly own: boolean }): string => (slot.own ? slot.name : t(`inventory.slot.${slot.id as DefaultSlot}`));

/** The slots in the order the player's page has them, with what is worn. */
export function wornSlots(book: StoredBook): WornSlot[] {
  const items = new Map(book.items.map((item) => [item.id, item]));
  const worn = new Map(book.equipped.map(({ slot, item }) => [slot, items.get(item) ?? null]));
  return shownSlots(book.slots).map((slot) => ({ id: slot.id, name: slotName(slot), item: worn.get(slot.id) ?? null }));
}

/** Everything an inventory holds, copies counted together; what is worn stands apart from its copies. */
export function inventoryRows(book: StoredBook): InventoryRow[] {
  const worn = new Map(wornSlots(book).flatMap(({ name, item }) => (item === null ? [] : [[item.id, name] as const])));
  return itemStacks(book.items, new Set(worn.keys())).map((stack) => ({ stack, slot: worn.get(stack.item.id) ?? null }));
}

/** The colour an item's rarity is told by; null where it has none, or one outside the ladder. */
export const toneOf = ({ tone, rarity }: BookItem): ItemTone | null => tone ?? rarityTone(rarity ?? undefined) ?? null;

export type RowOrder = 'name' | 'rarity';

/** The rows whose item says `query`, in its name, its kind or its text. */
export function foundRows(rows: readonly InventoryRow[], query: string): InventoryRow[] {
  const wanted = query.trim().toLowerCase();
  return rows.filter(({ stack: { item } }) => wanted === '' || [item.name, item.type, item.description].some((text) => text?.toLowerCase().includes(wanted)));
}

/** Rows by name, or the rarest first. */
export function orderedRows(rows: readonly InventoryRow[], order: RowOrder): InventoryRow[] {
  const step = ({ stack: { item } }: InventoryRow): number => ITEM_TONES.indexOf(toneOf(item) ?? 'common') + (item.rarity === null ? -1 : 0);
  return [...rows].sort((a, b) => (order === 'rarity' ? step(b) - step(a) : 0) || a.stack.item.name.localeCompare(b.stack.item.name));
}

/** A kind of item, how many there are of it, and of each rarity among them. */
export interface ItemKind {
  readonly kind: string;
  readonly count: number;
  readonly rarities: readonly { readonly rarity: string; readonly count: number }[];
}

/** The kinds of the rows, each once and by name, with how many of `found` are of it; its rarities, the most first. */
export function kindsOf(rows: readonly InventoryRow[], found: readonly InventoryRow[]): ItemKind[] {
  const kinds = [...new Set(rows.flatMap(({ stack: { item } }) => item.type ?? []))].sort((a, b) => a.localeCompare(b));
  return kinds.map((kind) => {
    const inside = found.filter(({ stack }) => stack.item.type === kind);
    const counts = new Map<string, number>();
    for (const { stack: { item: { rarity } } } of inside) if (rarity !== null) counts.set(rarity, (counts.get(rarity) ?? 0) + 1);
    return { kind, count: inside.length, rarities: [...counts].sort((a, b) => b[1] - a[1]).map(([rarity, count]) => ({ rarity, count })) };
  });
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
