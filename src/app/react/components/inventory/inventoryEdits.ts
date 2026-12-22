import type { App } from 'obsidian';
import { editInventory, inventoryAt, moveBetweenInventories, type InventoryPlace } from '../../../campaigns/inventory/campaignInventories';
import { editedPurse, type BookItem, type ItemStack, type PurseRow } from '../../../online/protocol/index';
import { newItemId, roomIn, withItems, withoutItems } from '../../../online/gm/book/bookHoldings';
import type { StoredBook } from '../../../online/gm/book/bookStore';
import { showNotice, showNoticeWithAction } from '../../../ui/notice';
import { t } from '../../../i18n';

/** How long an item just removed can be brought back. */
const UNDO_MS = 8000;

/** The most copies of a stack its inventory has room for. */
export const mostOf = (book: StoredBook, stack: ItemStack): number => roomIn(book) + stack.ids.length;

/** Makes a stack hold `change` copies more (fewer, below 0), one at least and no more than there is room for: more are copied from it, fewer leave its end. */
export function changeQuantity(app: App, place: InventoryPlace, stack: ItemStack, change: number, now: number = Date.now()): void {
  editInventory(app, place, (book) => {
    const held = stack.ids.filter((id) => book.items.some((item) => item.id === id));
    if (held.length === 0) return null;
    if (change < 0) return withoutItems(book, held.slice(Math.max(1, held.length + change)));
    return withItems(book, Array.from({ length: Math.min(change, roomIn(book)) }, (): BookItem => ({ ...stack.item, id: newItemId(), at: now })));
  });
}

/** Takes a stack out of an inventory, and offers to bring it back; offered again where there was no room for it. */
export function removeStack(app: App, place: InventoryPlace, stack: ItemStack): void {
  const before = inventoryAt(app, place);
  const removed = before.items.filter(({ id }) => stack.ids.includes(id));
  if (removed.length === 0 || !editInventory(app, place, (book) => withoutItems(book, stack.ids))) return;
  const offerBack = (): void => void showNoticeWithAction(t('inventory.removed', { item: stack.item.name }), t('inventory.undo'), () => {
    const worn = before.equipped.filter(({ item }) => stack.ids.includes(item));
    // What came back by itself, as with the file of another device, is not brought back a second time.
    if (editInventory(app, place, (book) => withItems(book, removed.filter(({ id }) => !book.items.some((item) => item.id === id)), worn))) return;
    showNotice(t('inventory.full'));
    offerBack();
  }, UNDO_MS);
  offerBack();
}

/** Moves a stack to another inventory of the campaign, and says so. */
export function moveStack(app: App, from: InventoryPlace, to: InventoryPlace, stack: ItemStack, name: string): void {
  const values = { item: stack.ids.length > 1 ? t('loot.give.copies', { count: stack.ids.length, item: stack.item.name }) : stack.item.name, name };
  showNotice(moveBetweenInventories(app, from, to, stack.ids) ? t('loot.give.done', values) : t('loot.give.failed', values));
}

/** Changes a purse as its fields were changed: from what they showed to what they say (`editedPurse`). */
export function changePurse(app: App, place: InventoryPlace, shown: readonly PurseRow[], typed: readonly PurseRow[]): void {
  editInventory(app, place, (book) => {
    const purse = editedPurse(book.purse, shown, typed);
    return purse === null ? null : { ...book, purse };
  });
}
