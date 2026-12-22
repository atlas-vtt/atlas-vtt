import type { Plugin } from 'obsidian';
import { CampaignRecipients } from '../campaigns/inventory/campaignRecipients';
import { CampaignBooks } from '../campaigns/players/CampaignBooks';
import { registerCharacterNoteTab } from '../characters/noteTabs/characterNoteTabs';
import { registerNoteTabViews } from '../characters/noteTabs/noteTabViews';
import { setCampaignRecipientSource } from '../loot/lootRecipients';
import { INVENTORY_NOTE_TAB } from '../react/components/inventory/CharacterInventory';
import { SHARED_NOTES_TAB } from '../react/components/playerNotes/SharedNotes';

/**
 * What the campaigns' characters own and their players share (their books file, read once the campaigns
 * are): the tabs beside their notes, and the people items are handed to while no table runs.
 */
export function registerCharacterInventories(plugin: Plugin, campaignsRead: Promise<void>): void {
  const books = CampaignBooks.open(plugin.app);
  plugin.register(() => CampaignBooks.release(plugin.app));
  void campaignsRead.then(() => books.whenLoaded()).catch((error: unknown) => console.error('[Atlas] Reading the campaigns\' books failed:', error));
  const recipients = new CampaignRecipients(plugin.app);
  setCampaignRecipientSource(recipients);
  plugin.register(() => {
    setCampaignRecipientSource(null);
    recipients.dispose();
  });
  plugin.register(registerCharacterNoteTab(INVENTORY_NOTE_TAB));
  plugin.register(registerCharacterNoteTab(SHARED_NOTES_TAB));
  registerNoteTabViews(plugin);
}
