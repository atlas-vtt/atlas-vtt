import type { App } from 'obsidian';
import type { StoredBook } from '../../online/gm/book/bookStore';
import { ownBookOf, writingsIn } from '../../online/gm/book/playerWritings';
import type { PinKind, WritingShare } from '../../online/protocol/index';
import { inventoryAt } from '../inventory/campaignInventories';
import type { InventoryOwner } from '../inventory/inventoryOwners';
import { QuestIndex } from '../quests/QuestIndex';

/** A note or pin a player shares with their GM, as text the player wrote: never read as Markdown, HTML or a link. */
export interface SharedText {
  readonly id: string;
  /** Empty for one without a title. */
  readonly title: string;
  readonly body: string;
  readonly shared: WritingShare;
  /** When it was last written; none for a pin. */
  readonly at?: number;
  /** What a pin marks; none for a note. */
  readonly pin?: PinKind;
  /** The quest a note is on. */
  readonly quest?: string;
}

/** What `book` holds that its player shares with the GM or with everyone: notes, the last written first, then pins. Nothing that is the player's alone. */
export function sharedIn(book: Pick<StoredBook, 'notes' | 'pins'>, questTitle: (id: string) => string | undefined): SharedText[] {
  const notes = book.notes.flatMap(({ id, title, body, at, shared, quest }): SharedText[] => {
    if (shared === undefined) return [];
    const on = quest === undefined ? undefined : questTitle(quest);
    return [{ id, title, body, at, shared, ...(on !== undefined && { quest: on }) }];
  });
  const pins = book.pins.flatMap(({ id, title, body, kind, shared }): SharedText[] => (shared === undefined ? [] : [{ id, title, body, pin: kind, shared }]));
  return [...notes.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)), ...pins];
}

/** What the player of a character shares with their GM in that campaign. */
export function sharedWithGm(app: App, { campaignId, characterId, playerId }: InventoryOwner): SharedText[] {
  const books = [ownBookOf(playerId), characterId].map((key) => inventoryAt(app, { campaignId, key }));
  return sharedIn(writingsIn(books), (id) => QuestIndex.forApp(app)?.all().find((quest) => quest.id === id)?.title);
}
