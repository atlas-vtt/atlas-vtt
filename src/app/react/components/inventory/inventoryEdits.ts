import type { App } from 'obsidian';
import { editInventory, inventoryAt, moveBetweenInventories, type InventoryPlace } from '../../../campaigns/inventory/campaignInventories';
import { editedPurse, itemStacks, mayEquip, withEquipped, type PurseRow } from '../../../online/protocol/index';
import { newItemId, roomIn, withItems, withoutItems } from '../../../online/gm/book/bookHoldings';
import type { StoredBook, StoredItem } from '../../../online/gm/book/bookStore';
import { showNotice, showNoticeWithAction } from '../../../ui/notice';
import { t } from '../../../i18n';
import { givenText } from '../loot/givenText';
import type { HeldStack } from './inventoryRows';

/** How long an item just removed can be brought back. */
const UNDO_MS = 8000;

/** The most copies of a stack its inventory has room for. */
export const mostOf = (book: StoredBook, stack: HeldStack): number => roomIn(book) + stack.ids.length;

/** Makes a stack hold `change` copies more (fewer, below 0), one at least and no more than there is room for: more are copied from it, fewer leave its end. */
export function changeQuantity(app: App, place: InventoryPlace, stack: HeldStack, change: number, now: number = Date.now()): void {
  editInventory(app, place, (book) => {
    const held = stack.ids.filter((id) => book.items.some((item) => item.id === id));
    if (held.length === 0) return null;
    if (change < 0) return withoutItems(book, held.slice(Math.max(1, held.length + change)));
    // The copies are the GM's, whoever wrote the item.
    const { by: _by, ...item } = stack.item;
    return withItems(book, Array.from({ length: Math.min(change, roomIn(book)) }, (): StoredItem => ({ ...item, id: newItemId(), at: now })));
  });
}

/**
 * The copies of a stack its book still holds, those carried last: a player may have worn, moved or used some since
 * the GM saw them.
 */
function liveCopies(book: StoredBook, { ids }: HeldStack): string[] {
  const isCarried = (id: string): boolean => !book.equipped.some(({ item }) => item === id);
  return ids.filter((id) => book.items.some((item) => item.id === id)).sort((a, b) => Number(isCarried(a)) - Number(isCarried(b)));
}

/** A copy that can be worn: one that is carried and reads as the stack does, else one of the stack's own. */
function wearable(book: StoredBook, stack: HeldStack): string | undefined {
  const worn = new Set(book.equipped.map(({ item }) => item));
  const [alike] = itemStacks([stack.item, ...book.items.filter(({ id }) => !worn.has(id))]);
  return alike?.ids[1] ?? liveCopies(book, stack)[0];
}

/** Puts a copy into a slot, whose own goes back among what is carried, or takes it off (null); answers which copy. */
export function equipStack(app: App, place: InventoryPlace, stack: HeldStack, slot: string | null): string | null {
  const item = slot === null ? stack.ids[0] : wearable(inventoryAt(app, place), stack);
  if (item === undefined) return null;
  return editInventory(app, place, (book) => (mayEquip(book, item, slot) ? { ...book, equipped: withEquipped(book.equipped, item, slot) } : null)) ? item : null;
}

/** Takes a stack out of an inventory, and offers to bring it back; offered again where there was no room for it. */
export function removeStack(app: App, place: InventoryPlace, stack: HeldStack): void {
  const before = inventoryAt(app, place);
  const removed = before.items.filter(({ id }) => stack.ids.includes(id));
  if (removed.length === 0 || !editInventory(app, place, (book) => withoutItems(book, stack.ids))) return;
  /** The book with what of the stack it has not got back by itself, as with the file of another device: that stays as it came. */
  const restored = (book: StoredBook): StoredBook | null => {
    const missing = removed.filter(({ id }) => !book.items.some((item) => item.id === id));
    return withItems(book, missing, before.equipped.filter(({ item }) => missing.some(({ id }) => id === item)));
  };
  const offerBack = (): void => void showNoticeWithAction(t('inventory.removed', { item: stack.item.name }), t('inventory.undo'), () => {
    if (editInventory(app, place, restored)) return;
    showNotice(t('inventory.full'));
    offerBack();
  }, UNDO_MS);
  offerBack();
}

/** Moves `count` copies of a stack to another inventory of the campaign, as far as there are as many and room for them, and says so. */
export function moveStack(app: App, from: InventoryPlace, to: InventoryPlace, stack: HeldStack, name: string, count: number): void {
  // From the end: a stack's line goes by its first copy, and stays as it is while that stays.
  const ids = liveCopies(inventoryAt(app, from), stack).slice(-count);
  showNotice(givenText(stack.item.name, name, moveBetweenInventories(app, from, to, ids), ids.length || count));
}

/** Changes a purse as its fields were changed: from what they showed to what they say (`editedPurse`). */
export function changePurse(app: App, place: InventoryPlace, shown: readonly PurseRow[], typed: readonly PurseRow[]): void {
  editInventory(app, place, (book) => {
    const purse = editedPurse(book.purse, shown, typed);
    return purse === null ? null : { ...book, purse };
  });
}
