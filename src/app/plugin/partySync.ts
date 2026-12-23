import type { Plugin } from 'obsidian';
import type { CampaignFiles } from '../campaigns/CampaignFiles';
import { CampaignPlay } from '../campaigns/campaignPlay';
import { CharacterFiles } from '../campaigns/partyValues/CharacterFiles';
import { PartySync } from '../campaigns/partyValues/PartySync';
import { characterResourceRules, resourceRules } from '../resources/collectionResources';
import { rulesLookup } from '../services/mapRules';
import { AssetService } from '../services/AssetService';
import { REFRESH_ASSETS } from '../services/assetEvents';

/**
 * Opens the app's `PartySync` before the views, so every restored map view joins it. It starts
 * once the campaigns and their characters files are read, follows changes of which library tokens
 * are player characters, and writes what waits when the plugin unloads.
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
    ready: campaignsRead.then(() => characters.load()),
  });
  PartySync.register(app, sync);
  plugin.registerEvent(app.workspace.on(REFRESH_ASSETS, () => sync.charactersChanged()));
  // The library's tokens are known once its index is read, after the storage is ready.
  void campaignsRead.then(() => assets.initialize()).then(() => sync.charactersChanged(), () => undefined);
  plugin.register(() => {
    PartySync.release(app);
    characters.destroy();
  });
}
