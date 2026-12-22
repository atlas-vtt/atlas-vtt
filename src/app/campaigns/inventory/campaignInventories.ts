import type { App } from 'obsidian';
import { campaignBookSource, type CampaignBookSource } from '../../online/gm/book/campaignBookSource';
import { newItemId, roomIn, withItems } from '../../online/gm/book/bookHoldings';
import { EMPTY_BOOK, type StoredBook } from '../../online/gm/book/bookStore';
import { bookItemOf } from '../../online/gm/book/bookItem';
import { moveItems } from '../../online/gm/book/partyMoves';
import type { LootDraw } from '../../loot/lootRoller';
import { REFRESH_ASSETS } from '../../services/assetEvents';
import { CampaignFiles } from '../CampaignFiles';
import { CampaignPlay } from '../campaignPlay';
import { CampaignBooks } from '../players/CampaignBooks';
import { CampaignPlayers } from '../players/CampaignPlayers';

/**
 * What the characters of a campaign and its party own, as the GM sees and changes it in Obsidian,
 * with a table running or without. A running table reads and changes the same books (`campaignBookSource`),
 * so what the GM changes here is what players hold there, and the other way round.
 */

/** Whose inventory: a character's by its library token's id, or the party's (`PARTY_BOOK`), in one campaign. */
export interface InventoryPlace {
  readonly campaignId: string;
  readonly key: string;
}

function sourceOf(app: App, campaignId: string): CampaignBookSource | null {
  const books = CampaignBooks.forApp(app);
  return books === undefined ? null : campaignBookSource(books, campaignId);
}

/** The book as it is now, with what a running table has not written yet. */
export const inventoryAt = (app: App, { campaignId, key }: InventoryPlace): StoredBook => sourceOf(app, campaignId)?.read(key) ?? EMPTY_BOOK;

/** Whether the campaign's books can be changed here: not where a newer Atlas wrote them. */
export const canEditInventories = (app: App, campaignId: string): boolean => CampaignBooks.forApp(app)?.canChange(campaignId) ?? false;

/** Changes a book; false where `change` answers null or it cannot be kept. */
export const editInventory = (app: App, { campaignId, key }: InventoryPlace, change: (book: StoredBook) => StoredBook | null): boolean => sourceOf(app, campaignId)?.edit(key, change) ?? false;

/** Puts `quantity` copies of an item into an inventory, each an item of its own, as far as it has room; says how many went in. */
export function addToInventory(app: App, place: InventoryPlace, draw: LootDraw, quantity = 1, now: number = Date.now()): number {
  let added = 0;
  const done = editInventory(app, place, (book) => {
    const copies = Array.from({ length: Math.min(quantity, roomIn(book)) }, () => bookItemOf(draw, newItemId(), now)).filter((item) => item !== null);
    added = copies.length;
    return added === 0 ? null : withItems(book, copies);
  });
  return done ? added : 0;
}

/** Moves items from one inventory of a campaign to another of it, as many as the other has room for; says how many went. */
export function moveBetweenInventories(app: App, from: InventoryPlace, to: InventoryPlace, ids: readonly string[], now: number = Date.now()): number {
  if (from.campaignId !== to.campaignId || from.key === to.key) return 0;
  const moved = moveItems(inventoryAt(app, from), inventoryAt(app, to), ids, now);
  return typeof moved !== 'string' && sourceOf(app, from.campaignId)?.replace([[from.key, moved.from], [to.key, moved.to]]) === true ? moved.count : 0;
}

/** Calls `listener` whenever a book of the campaign may read otherwise: changed here, by a running table or on another device. */
export function onInventoryChange(app: App, campaignId: string, listener: () => void): () => void {
  const stops = [sourceOf(app, campaignId)?.onChange(listener), CampaignBooks.forApp(app)?.onChange(listener)];
  return () => {
    for (const stop of stops) stop?.();
  };
}

/** Calls `listener` whenever who owns which character may be another: a campaign, its players, the played one or a library token changed. */
export function onOwnersChange(app: App, listener: () => void): () => void {
  const ref = app.workspace.on(REFRESH_ASSETS, listener);
  const stops = [CampaignFiles.forApp(app)?.onChange(listener), CampaignPlayers.forApp(app)?.onChange(listener), CampaignPlay.forApp(app).onChange(listener)];
  return () => {
    app.workspace.offref(ref);
    for (const stop of stops) stop?.();
  };
}
