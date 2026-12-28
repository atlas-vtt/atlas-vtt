import type { Plugin } from 'obsidian';
import type { CampaignFiles } from '../campaigns/CampaignFiles';
import { CampaignPlay } from '../campaigns/campaignPlay';
import { CharacterFiles } from '../campaigns/partyValues/CharacterFiles';
import { PartySync } from '../campaigns/partyValues/PartySync';
import { characterResourceRules, resourceRules } from '../resources/collectionResources';
import { readAlike } from '../resources/rulesFollowing';
import { readStatblockRecord } from '../statblocks/resolve/statblockRecord';
import { rulesLookup } from '../services/mapRules';
import { AssetService } from '../services/AssetService';
import { COLLECTION_SETTINGS_CHANGED, REFRESH_ASSETS } from '../services/assetEvents';

/**
 * Opens the app's `PartySync` before the views, so every restored map view joins it. It starts
 * once the campaigns, their characters files and the library are read, follows changes of which
 * library tokens are player characters, and writes what waits when the plugin unloads.
 */
export function registerPartySync(plugin: Plugin, campaigns: CampaignFiles, campaignsRead: Promise<void>): void {
  const { app } = plugin;
  const characters = new CharacterFiles(app);
  const assets = AssetService.getInstance(app);
  const sync = new PartySync({
    app,
    campaigns,
    play: CampaignPlay.forApp(app),
    characters,
    tokens: () => assets.loadedTokenAssets(),
    resourceRules: (mapPath) => resourceRules(rulesLookup(app), mapPath),
    characterRules: (collection) => (collection === null ? resourceRules(rulesLookup(app), null) : characterResourceRules(rulesLookup(app), collection)),
    oneField: async (statblockPath) => {
      const statblock = await readStatblockRecord(app, statblockPath);
      return !statblock || readAlike(statblock.record, 'drains:hp', 'drains:hitpoints', statblock.meanings);
    },
    ready: campaignsRead.then(() => Promise.all([characters.load(), assets.vaultChecked()])).then(() => undefined),
  });
  PartySync.register(app, sync);
  plugin.registerEvent(app.workspace.on(REFRESH_ASSETS, () => sync.charactersChanged()));
  plugin.registerEvent(app.workspace.on(COLLECTION_SETTINGS_CHANGED, () => sync.collectionRulesChanged()));
  plugin.register(() => {
    PartySync.release(app);
    characters.destroy();
  });
}
