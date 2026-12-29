import type { App } from 'obsidian';
import { ownBookOf, writingsIn } from '../../online/gm/book/playerWritings';
import { inventoryAt } from '../inventory/campaignInventories';
import type { InventoryOwner } from '../inventory/inventoryOwners';
import { CampaignPlayers } from '../players/CampaignPlayers';
import { QuestIndex } from '../quests/QuestIndex';
import { sharedIn, type SharedText } from './sharedTexts';

/** What the player of a character shares with their GM in that campaign. */
export function sharedWithGm(app: App, { campaignId, characterId, playerId }: InventoryOwner): SharedText[] {
  const books = [ownBookOf(playerId), characterId].map((key) => inventoryAt(app, { campaignId, key }));
  const others = (CampaignPlayers.forApp(app)?.of(campaignId).players ?? []).filter(({ id }) => id !== playerId);
  return sharedIn(writingsIn(books), (id) => QuestIndex.forApp(app)?.all().find((quest) => quest.id === id)?.title, others);
}
