import type { Plugin } from 'obsidian';
import { CampaignRecipients } from '../campaigns/inventory/campaignRecipients';
import { CampaignBooks } from '../campaigns/players/CampaignBooks';
import { registerCharacterNoteTab } from '../characters/noteTabs/characterNoteTabs';
import { registerNoteTabViews } from '../characters/noteTabs/noteTabViews';
import { setCampaignRecipientSource } from '../loot/lootRecipients';
import { flushBookSources } from '../online/gm/book/campaignBookSource';
import { INVENTORY_NOTE_TAB } from '../react/components/inventory/CharacterInventory';
import { SHARED_NOTES_TAB } from '../react/components/playerNotes/SharedNotes';
import { waitBeforeQuit } from '../utils/quitTasks';

/**
 * What the campaigns' characters own and their players share (their books file, read once the campaigns
 * are): the tabs beside their notes, and the people items are handed to while no table runs.
 */
export function registerCharacterInventories(plugin: Plugin, campaignsRead: Promise<void>): void {
  const books = CampaignBooks.open(plugin.app);
  // What a table changed waits a moment for the file (`BOOK_WRITE_MS`): it is on disk before Obsidian quits, and begun before Atlas unloads.
  plugin.registerEvent(plugin.app.workspace.on('quit', (tasks) => {
    flushBookSources(books);
    if (books.hasUnwritten()) waitBeforeQuit(tasks, books.flush(), 'Saving the campaigns\' inventories');
  }));
  plugin.register(() => {
    flushBookSources(books);
    CampaignBooks.release(plugin.app);
  });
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
