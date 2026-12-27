import type { App } from 'obsidian';
import type { StoredBook } from '../../online/gm/book/bookStore';
import { ownBookOf, writingsIn } from '../../online/gm/book/playerWritings';
import { GM_AUTHOR, readsShare, type PinKind, type WritingShare } from '../../online/protocol/index';
import { inventoryAt } from '../inventory/campaignInventories';
import type { InventoryOwner } from '../inventory/inventoryOwners';
import { CampaignPlayers } from '../players/CampaignPlayers';
import { QuestIndex } from '../quests/QuestIndex';

/** Another player of the campaign, by id and name. */
interface Player {
  readonly id: string;
  readonly name: string;
}

/** A note or pin a player shares with their GM, as text the player wrote: never read as Markdown, HTML or a link. */
export interface SharedText {
  readonly id: string;
  /** Empty for one without a title. */
  readonly title: string;
  readonly body: string;
  /** Who else reads it: everyone, or the other players by name; none but the GM where it names none of them. */
  readonly readers: 'all' | readonly string[];
  /** When it was last written; none for a pin. */
  readonly at?: number;
  /** What a pin marks; none for a note. */
  readonly pin?: PinKind;
  /** The quest a note is on. */
  readonly quest?: string;
}

/** Who else reads what is shared so: a player who is none of `others` any more reads nothing. */
const readersOf = (shared: WritingShare, others: readonly Player[]): SharedText['readers'] =>
  (shared === 'all' ? 'all' : others.filter(({ id }) => readsShare(shared, id)).map(({ name }) => name));

/**
 * What `book` holds that its player shares with the GM, alone, with other players too or with everyone: notes, the
 * last written first, then pins. Nothing that is the player's alone or shared with other players alone. `others`: the
 * campaign's other players.
 */
export function sharedIn(book: Pick<StoredBook, 'notes' | 'pins'>, questTitle: (id: string) => string | undefined, others: readonly Player[]): SharedText[] {
  const notes = book.notes.flatMap(({ id, title, body, at, shared, quest }): SharedText[] => {
    if (shared === undefined || !readsShare(shared, GM_AUTHOR)) return [];
    const on = quest === undefined ? undefined : questTitle(quest);
    return [{ id, title, body, at, readers: readersOf(shared, others), ...(on !== undefined && { quest: on }) }];
  });
  const pins = book.pins.flatMap(({ id, title, body, kind, shared }): SharedText[] => (shared === undefined || !readsShare(shared, GM_AUTHOR) ? [] : [{ id, title, body, pin: kind, readers: readersOf(shared, others) }]));
  return [...notes.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)), ...pins];
}

/** What the player of a character shares with their GM in that campaign. */
export function sharedWithGm(app: App, { campaignId, characterId, playerId }: InventoryOwner): SharedText[] {
  const books = [ownBookOf(playerId), characterId].map((key) => inventoryAt(app, { campaignId, key }));
  const others = (CampaignPlayers.forApp(app)?.of(campaignId).players ?? []).filter(({ id }) => id !== playerId);
  return sharedIn(writingsIn(books), (id) => QuestIndex.forApp(app)?.all().find((quest) => quest.id === id)?.title, others);
}
