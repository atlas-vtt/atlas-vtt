import type { Plugin } from 'obsidian';
import { CampaignPlay } from '../campaigns/campaignPlay';
import { followPlayerFolders, playedPlayerFolders } from '../campaigns/playedPlayerFolders';
import type { AtlasAccount } from '../account/AtlasAccount';
import { onlinePlayAvailable } from '../account/tokenStore.ts';
import { ONLINE_COMMANDS } from '../online/gm/onlineCommands.ts';
import { setNoteLinkGate } from '../online/gm/book/noteLinkGate.ts';
import { setQuestGate } from '../online/gm/book/questGate.ts';
import { setRestGate } from '../online/gm/book/restGate.ts';
import { setStatblockGate } from '../online/gm/book/statblockGate.ts';
import { setWorldMapGate } from '../online/gm/book/worldMapGate.ts';
import { OnlineFeature } from '../online/gm/OnlineFeature.ts';
import { setTokenOwners } from '../online/gm/tokenOwners.ts';
import type { TableChat } from '../online/gm/tableChat.ts';
import { onlineDataFile } from '../online/gm/onlineData.ts';
import type { AtlasSettingSection } from '../settings/settingSections';
import { campaignQuestGate } from './campaignQuestGate';
import { campaignWorldMapGate } from './campaignWorldMapGate';
import { showCampaignMapOnCurtain } from './curtainCampaignMap';
import { characterRestGate } from './characterRestGate';
import { characterStatblockGate } from './characterStatblockGate';
import { vaultNoteLinks } from './vaultNoteLinks';

/** Online play as the plugin holds it. */
export interface OnlinePlay {
  /** Its sections of Atlas's settings; none where it cannot run. */
  settingsSections(): AtlasSettingSection[];
  /** The table's log for other plugins; null where online play cannot run. */
  chat(): TableChat | null;
}

/**
 * Loads online play with the plugin, in an Obsidian that keeps the account token safe. Nothing
 * connects until the GM starts a table. In an older Obsidian it loads nothing, offers no commands
 * and plays no campaign.
 */
export function registerOnlinePlay(plugin: Plugin, account: AtlasAccount): OnlinePlay {
  if (!onlinePlayAvailable()) {
    // A campaign is played only while its online table runs: a synced vault may say one is played.
    CampaignPlay.forApp(plugin.app).stop();
    return { settingsSections: () => [], chat: () => null };
  }
  setWorldMapGate(campaignWorldMapGate(plugin.app));
  setQuestGate(campaignQuestGate(plugin.app));
  setStatblockGate(characterStatblockGate(plugin.app));
  setRestGate(characterRestGate(plugin.app));
  setNoteLinkGate(vaultNoteLinks(plugin.app, playedPlayerFolders(plugin.app)));
  followPlayerFolders(plugin);
  plugin.register(() => {
    setWorldMapGate(null);
    setQuestGate(null);
    setStatblockGate(null);
    setRestGate(null);
    setNoteLinkGate(null);
  });
  // Registered after the gate cleanup so LIFO unload stops following before `setWorldMapGate(null)` notifies
  plugin.register(showCampaignMapOnCurtain(plugin.app));
  const feature = plugin.addChild(new OnlineFeature(plugin, onlineDataFile(plugin.app), account));
  // A token's own menu gives it to a player while a table runs.
  setTokenOwners(() => feature.online.tokenOwners());
  plugin.register(() => setTokenOwners(null));
  for (const { id, name } of ONLINE_COMMANDS) {
    plugin.addCommand({ id, name, checkCallback: (checking) => feature.runCommand(id, checking) });
  }
  return { settingsSections: () => feature.settingsSections(), chat: () => feature.chat };
}
