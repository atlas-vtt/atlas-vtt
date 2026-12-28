import { useEffect, useState, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import { onlinePlayAvailable } from '../../../account/tokenStore';
import { CampaignFiles } from '../../../campaigns/CampaignFiles';
import { CampaignPlay } from '../../../campaigns/campaignPlay';
import { playerTokensRevision, subscribePlayerTokens } from '../../../characters/playerTokens';
import { campaignMemories } from '../../../plugin/campaignMemories';
import { floorAccess, mayKnowFloor } from '../../../services/playersFloors';
import { WorldMapReads } from '../../../services/worldMapReads';
import type { SceneLevel } from '../../../types/sceneLevelTypes';
import { runInBackground } from '../../../utils/backgroundTask';
import { useAtlasStore, useViewStoreHook } from '../../ViewStoreContext';

/** How online players open a level on their Map screen: from the scene's other levels too, only by a pin that leads there, or not at all. */
export type PlayersFloor = 'open' | 'pin' | 'shut';

const NONE: ReadonlySet<string> = new Set();

/** The levels some player of the campaign played remembers exploring, read again when the scene's light, levels or memory change. */
function useExplored(app: App, several: boolean): ReadonlySet<string> {
  const store = useViewStoreHook();
  const levels = useAtlasStore((state) => state.levels);
  const lighting = useAtlasStore((state) => state.lighting);
  const exploredMask = useAtlasStore((state) => state.exploredMask);
  const exploredMasks = useAtlasStore((state) => state.exploredMasks);
  const [explored, setExplored] = useState(NONE);
  useEffect(() => {
    let current = true;
    const { mapPath, ...state } = store.getState();
    const playing = CampaignPlay.forApp(app).playing();
    const reading = !several || !mapPath || playing === null ? Promise.resolve(NONE)
      : new WorldMapReads().begin().explored(mapPath, { state, levels }, campaignMemories(app, playing, () => CampaignFiles.forApp(app)));
    runInBackground(reading.then((found) => {
      if (current) setExplored(found);
    }), 'Reading which levels players explored');
    return () => { current = false; };
  }, [app, store, several, levels, lighting, exploredMask, exploredMasks]);
  return explored;
}

/** How players open each of a scene's levels (`shown`), as their Map screen has it; null where there is no online play, or only one level. */
export function usePlayersFloors(app: App, shown: readonly SceneLevel[]): readonly PlayersFloor[] | null {
  const told = shown.length > 1 && onlinePlayAvailable();
  const explored = useExplored(app, told);
  // Whose a token is may change without the scene.
  useSyncExternalStore(subscribePlayerTokens, playerTokensRevision, playerTokensRevision);
  // One text, so a token's move draws nothing anew.
  const floors = useAtlasStore((state) => (told ? shown.map((level): PlayersFloor => {
    const access = floorAccess(level, state);
    return mayKnowFloor(access, explored.has(level.id)) ? 'open' : access === 'shut' ? 'shut' : 'pin';
  }).join(' ') : ''));
  return floors === '' ? null : (floors.split(' ') as PlayersFloor[]);
}
