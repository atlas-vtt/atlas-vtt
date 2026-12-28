import type { App } from 'obsidian';
import type { LootRecipient, LootRecipientSource } from '../../loot/lootRecipients';
import type { LootDraw } from '../../loot/lootRoller';
import { PARTY_BOOK } from '../../online/gm/book/partyMoves';
import { RecipientListeners } from '../../online/gm/book/recipientListeners';
import { addToInventory, onOwnersChange, type InventoryPlace } from './campaignInventories';
import { campaignsWithPlayers } from './inventoryOwners';

/** The people the GM can hand an item to while no table runs: every campaign's party and its players' characters. */
export class CampaignRecipients implements LootRecipientSource {
  private readonly listeners = new RecipientListeners();
  private readonly stop: () => void;

  constructor(private readonly app: App) {
    this.stop = onOwnersChange(app, () => this.listeners.tell(this.recipients()));
  }

  recipients(): LootRecipient[] {
    return this.targets().map(({ place: _place, ...recipient }) => recipient);
  }

  give(recipientId: string, draw: LootDraw): boolean {
    const target = this.targets().find(({ id }) => id === recipientId);
    return target?.place != null && addToInventory(this.app, target.place, draw) === 1;
  }

  subscribe(listener: () => void): () => void {
    return this.listeners.subscribe(listener);
  }

  dispose(): void {
    this.stop();
  }

  private targets(): (LootRecipient & { readonly place: InventoryPlace | null })[] {
    const campaigns = campaignsWithPlayers(this.app);
    return campaigns.flatMap(({ id: campaignId, name, owners }) => {
      const campaign = campaigns.length > 1 ? { campaign: name } : {};
      const place = (key: string): { id: string; place: InventoryPlace } => ({ id: `${campaignId}/${key}`, place: { campaignId, key } });
      return [
        { ...place(PARTY_BOOK), name: '', character: null, party: true as const, ...campaign },
        ...owners.map(({ characterId, characterName, playerName }) => ({ ...place(characterId), name: playerName, character: characterName, ...campaign })),
      ];
    });
  }
}
