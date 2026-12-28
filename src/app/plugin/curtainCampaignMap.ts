import type { App } from 'obsidian';
import { onWorldMapChange } from '../online/gm/book/worldMapGate.ts';
import { campaignMapPicture } from '../services/campaignMapPicture';
import { LatestRequestQueue } from '../services/latestRequestQueue';
import { showCurtainPicture } from '../services/playerCurtain';
import { PlayerWindowService } from '../services/PlayerWindowService';
import { playerWindowStore } from '../stores/playerWindowStore';
import { runInBackground } from '../utils/backgroundTask';
import { getLoadedAtlasView } from './atlasLeaves';

/** The longest side the map is drawn at: a 4K screen's. */
const MAX_SIDE = 3840;

/**
 * While the curtain hides the map on the player window, the window shows the world map of the campaign
 * being played instead (`campaignMapPicture`), and black where there is none. It follows the campaign:
 * a world map changed, fogged or opened meanwhile is drawn anew. The curtain itself falls at once and
 * waits for no picture. Returns what stops it.
 */
export function showCampaignMapOnCurtain(app: App): () => void {
  const queue = new LatestRequestQueue();
  let stopFollowing: (() => void) | null = null;
  let shown: HTMLCanvasElement | null = null;

  const draw = (): void => {
    runInBackground(queue.run(async (isSuperseded) => {
      const win = PlayerWindowService.getInstance()?.getWindow();
      if (!win) return;
      // The screen's size, not the window's, which may go full screen meanwhile
      const side = Math.ceil(Math.max(win.screen.width, win.screen.height) * (win.devicePixelRatio || 1));
      // The map is read from its scene's file: fog painted a moment ago has to be in it
      await getLoadedAtlasView(app)?.atlasStore.flushStorage();
      const picture = await campaignMapPicture(app, Math.min(side, MAX_SIDE), shown).catch((error: unknown) => {
        console.error('[Atlas] The campaign map could not be shown on the player window:', error);
        return null;
      });
      if (isSuperseded() || win.closed || picture === shown) return;
      showCurtainPicture(win.document, picture);
      shown = picture;
    }), 'Showing the campaign map on the player window');
  };
  const stop = (): void => {
    stopFollowing?.();
    stopFollowing = null;
    shown = null;
    queue.cancel();
  };
  const follow = (): void => {
    const { isOpen, curtain } = playerWindowStore.getState();
    const isDown = isOpen && curtain;
    if (isDown === (stopFollowing !== null)) return;
    if (!isDown) {
      stop();
      return;
    }
    stopFollowing = onWorldMapChange(draw);
    draw();
  };

  follow();
  const unsubscribe = playerWindowStore.subscribe(follow);
  return () => {
    unsubscribe();
    stop();
  };
}
