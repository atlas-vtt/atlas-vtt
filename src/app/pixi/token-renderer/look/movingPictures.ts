import { Texture } from 'pixi.js';
import { lookSource } from '../../../tokenLooks/lookSource';
import type { PictureRef } from '../../../tokenLooks/shownLook';
import type { ArtHold } from '../art/artHold';

/** One drawing's hold on a moving picture of a look: a ring's animation, an effect's. */
export interface MovingHold {
  /** The picture once a frame of it is there; null where it cannot be played, and its still stays. Never rejects. */
  readonly texture: Promise<Texture | null>;
  /** Whether the drawing is seen: a picture plays only while one that shows it is. A hold starts seen. */
  setSeen(seen: boolean): void;
  /** Hears another texture take its place, or none (its still shows again), before the one before is destroyed. Null stops it. */
  onReplaced(listener: ((texture: Texture | null) => void) | null): void;
  /** Lets go. Once only. */
  release(): void;
}

/** What plays the moving pictures of looks in one view, each opened once however many tokens show it. */
export interface MovingPictures {
  /** A hold on `picture`; null where this view does not play it. */
  hold(picture: PictureRef): MovingHold | null;
}

/** A view's token art (`TextureCache`), as far as looks play by it. */
interface VaultArt {
  hold(imagePath: string, missing: () => Texture): ArtHold;
  evict(imagePath: string): void;
}

/**
 * Plays rings and effects as `cache` plays the token art of its view: one player a file, only while a token that shows
 * it is in view, within the same number that play at once. A file no look shows any more is closed at once.
 */
export function vaultMovingPictures(cache: VaultArt): MovingPictures {
  return {
    hold: (picture) => {
      if (picture.kind !== 'vault' || lookSource.pictureUrl(picture) === null) return null;
      const hold = cache.hold(picture.path, () => Texture.EMPTY);
      return {
        texture: hold.texture.then((texture) => (texture === Texture.EMPTY ? null : texture)),
        setSeen: (seen) => hold.setSeen(seen),
        onReplaced: (listener) => hold.onReplaced(listener),
        release: () => {
          hold.release();
          cache.evict(picture.path);
        },
      };
    },
  };
}
