import { callOf } from './apiShape';

/**
 * Atlas's player view, as far as the importer shows on it (API 0.3, newer Atlases only): a picture shown to the players
 * as Atlas shows an image of the vault, in its player window and at an online table, a handout its bar takes back.
 * Atlas says what came of it in its own notices.
 */
export interface AtlasPlayerView {
  /**
   * PNG or WebP bytes, kept in Atlas's one handout file under `name`: whether the players are shown it (no player window
   * open and no table online: not, which Atlas says itself). Rejects bytes Atlas does not take, and an Atlas gone.
   */
  readonly showImage: (image: ArrayBuffer, name: string) => Promise<boolean>;
}

/** Atlas's player view; `null` where Atlas has none. */
export function playerViewOf(api: Record<string, unknown>): AtlasPlayerView | null {
  const showImage = callOf(api.playerView, 'showImage');
  // An Atlas that answers nothing showed the picture.
  return showImage ? { showImage: async (image, name) => (await showImage(image, name)) !== false } : null;
}
