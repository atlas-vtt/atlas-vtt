import { TFolder, type App, type Plugin } from 'obsidian';
import { CampaignFiles, type CampaignStorage } from './CampaignFiles';
import { CampaignPlay } from './campaignPlay';
import { CampaignService } from './CampaignService';
import { onPlayedCampaignChange } from './playedCampaign';
import { movedPlayerFolders, readPlayerFolders } from './playerFolders';

/** The folders players may open notes of now, and who hears of a change. */
export interface OpenFolders {
  now(): readonly string[];
  onChange(listener: () => void): () => void;
}

/** The folders of the campaign this device plays; none while it plays none. */
export function playedPlayerFolders(
  app: App,
  play: () => CampaignPlay = () => CampaignPlay.forApp(app),
  storage: () => CampaignStorage | undefined = () => CampaignFiles.forApp(app),
): OpenFolders {
  return {
    now: () => {
      const id = play().playing();
      const stored = id === null ? undefined : storage()?.entries().find((campaign) => campaign.id === id);
      return readPlayerFolders(stored?.playerFolders);
    },
    onChange: (listener) => onPlayedCampaignChange(app, listener, play, storage),
  };
}

/** Follows folders renamed or moved in every campaign that opens them, or one in them, to its players. */
export function followPlayerFolders(plugin: Plugin, storage: () => CampaignStorage | undefined = () => CampaignFiles.forApp(plugin.app)): void {
  plugin.registerEvent(plugin.app.vault.on('rename', (file, from) => {
    const files = storage();
    if (!(file instanceof TFolder) || files === undefined) return;
    const campaigns = new CampaignService(files);
    for (const { id, playerFolders, readOnly } of campaigns.list()) {
      const moved = readOnly === true || playerFolders === undefined ? null : movedPlayerFolders(playerFolders, from, file.path);
      if (moved !== null) campaigns.update(id, { playerFolders: moved });
    }
  }));
}
