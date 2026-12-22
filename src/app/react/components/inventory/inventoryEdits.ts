import type { App } from 'obsidian';
import { editInventory, inventoryAt, moveBetweenInventories, type InventoryPlace } from '../../../campaigns/inventory/campaignInventories';
import { MAX_BOOK_ITEMS, withoutItem, type BookItem, type ItemStack, type PurseRow } from '../../../online/protocol/index';
import type { StoredBook } from '../../../online/gm/book/bookStore';
import { showNotice, showNoticeWithAction } from '../../../ui/notice';
import { randomHex } from '../../../utils/randomHex';
import { t } from '../../../i18n';

/** How long an item just removed can be brought back. */
const UNDO_MS = 8000;

const without = (book: StoredBook, ids: readonly string[]): StoredBook => ids.reduce((left, id) => withoutItem(left, id) ?? left, book);

/** The most copies of a stack its inventory has room for. */
export const mostOf = (book: StoredBook, stack: ItemStack): number => MAX_BOOK_ITEMS - book.items.length + stack.ids.length;

/** Makes a stack hold `quantity` copies (one at least): more are copied from it, fewer leave its end. */
export function setQuantity(app: App, place: InventoryPlace, stack: ItemStack, quantity: number, now: number = Date.now()): void {
  editInventory(app, place, (book) => {
    const wanted = Math.max(1, Math.min(quantity, mostOf(book, stack)));
    if (wanted <= stack.ids.length) return without(book, stack.ids.slice(wanted));
    const copies = Array.from({ length: wanted - stack.ids.length }, (): BookItem => ({ ...stack.item, id: randomHex(12), at: now }));
    return { ...book, items: [...book.items, ...copies] };
  });
}

/** Takes a stack out of an inventory, and offers to bring it back. */
export function removeStack(app: App, place: InventoryPlace, stack: ItemStack): void {
  const before = inventoryAt(app, place);
  const removed = before.items.filter(({ id }) => stack.ids.includes(id));
  const worn = before.equipped.filter(({ item }) => stack.ids.includes(item));
  if (!editInventory(app, place, (book) => without(book, stack.ids))) return;
  showNoticeWithAction(t('inventory.removed', { item: stack.item.name }), t('inventory.undo'), () => {
    editInventory(app, place, (book) => {
      const slots = new Set(book.equipped.map(({ slot }) => slot));
      return { ...book, items: [...book.items, ...removed].slice(-MAX_BOOK_ITEMS), equipped: [...book.equipped, ...worn.filter(({ slot }) => !slots.has(slot))] };
    });
  }, UNDO_MS);
}

/** Moves a stack to another inventory of the campaign, and says so. */
export function moveStack(app: App, from: InventoryPlace, to: InventoryPlace, stack: ItemStack, name: string): void {
  const values = { item: stack.ids.length > 1 ? t('loot.give.copies', { count: stack.ids.length, item: stack.item.name }) : stack.item.name, name };
  showNotice(moveBetweenInventories(app, from, to, stack.ids) ? t('loot.give.done', values) : t('loot.give.failed', values));
}

export const setPurse = (app: App, place: InventoryPlace, purse: readonly PurseRow[]): boolean => editInventory(app, place, (book) => ({ ...book, purse }));
