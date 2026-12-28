import type { App } from 'obsidian';
import type { CampaignStorage } from '../campaigns/CampaignFiles';
import { atlasPlayerSettings, everyoneSharesVision } from '../online/gm/atlasLighting.ts';
import { VaultMemoryStore } from '../online/gm/memory/VaultMemoryStore.ts';
import type { PlayerMemories } from '../services/worldMapReads';
import { tableControlsStore } from '../stores/tableControlsStore';
import { toBase64 } from '../utils/base64';

const PNG_DATA_URL = 'data:image/png;base64,';

/** Whether every player sees the party's memory now. */
export const sharesMemory = (app: App): boolean => everyoneSharesVision(atlasPlayerSettings(app), tableControlsStore.getState().playMode);

/** What players of campaign `playing` saved of scenes' floors (`VaultMemoryStore`), and the folders read for it, into `folders`. */
export function campaignMemories(app: App, playing: string, storage: () => CampaignStorage | undefined, folders: Set<string> = new Set()): PlayerMemories {
  const store = new VaultMemoryStore(app, playing, () => false, (id) => storage()?.pathOf(id) ?? null);
  return {
    shared: () => sharesMemory(app),
    of: async (floor) => {
      const folder = store.folderOf(floor);
      if (folder === null) return new Map();
      folders.add(folder);
      const players = await store.players(floor);
      const saved = await Promise.all(players.map(async (player) => [player, await store.read(floor, player)] as const));
      return new Map(saved.flatMap(([player, png]) => (png == null ? [] : [[player, `${PNG_DATA_URL}${toBase64(png)}`] as const])));
    },
  };
}
