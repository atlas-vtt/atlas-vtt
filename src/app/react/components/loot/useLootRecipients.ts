import { useSyncExternalStore } from 'react';
import { lootRecipients, subscribeLootRecipients, type LootRecipient } from '../../../loot/lootRecipients';

/** The people an item can be handed to, kept up to date; none while no campaign has players. */
export function useLootRecipients(): readonly LootRecipient[] {
  return useSyncExternalStore(subscribeLootRecipients, lootRecipients, lootRecipients);
}
