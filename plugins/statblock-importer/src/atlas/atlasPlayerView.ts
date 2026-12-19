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
  /** The handout players are shown, from anywhere in Atlas, and the way to take it back; `null` from an Atlas without it. */
  readonly handout: AtlasHandout | null;
}

/** Whether players are shown a handout now (a picture, in the player window or at an online table, or the loot window). */
export interface AtlasHandout {
  readonly shown: () => boolean;
  /** Calls `listener` whenever `shown` may answer otherwise; the returned function stops. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Takes the handout back from the players, as the player window bar's button does. */
  readonly takeBack: () => void;
}

/** Atlas's handout members, each feature-detected under the same API version: all three, or none. */
function handoutOf(view: unknown): AtlasHandout | null {
  const shown = callOf(view, 'handoutShown');
  const onChange = callOf(view, 'onHandoutChange');
  const takeBack = callOf(view, 'takeBackHandout');
  if (!shown || !onChange || !takeBack) return null;
  return {
    shown: () => shown() === true,
    subscribe: (listener) => {
      const remove = onChange(listener);
      return () => {
        if (typeof remove === 'function') remove();
      };
    },
    takeBack: () => void takeBack(),
  };
}

/** Atlas's player view; `null` where Atlas has none. */
export function playerViewOf(api: Record<string, unknown>): AtlasPlayerView | null {
  const showImage = callOf(api.playerView, 'showImage');
  // An Atlas that answers nothing showed the picture.
  return showImage ? { showImage: async (image, name) => (await showImage(image, name)) !== false, handout: handoutOf(api.playerView) } : null;
}
