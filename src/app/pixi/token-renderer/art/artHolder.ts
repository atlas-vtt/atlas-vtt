import type { Texture } from 'pixi.js';
import type { ArtFrames, LoadedArt } from './loadedArt';

/** One hold on art (`TextureCache.hold`), and what it claimed of the art it shows. */
export interface Holder {
  seen: boolean;
  art: LoadedArt | null;
  frames: ArtFrames | null;
  /** Hears the art replaced (`ArtHold.onReplaced`). */
  replaced: ((texture: Texture) => void) | null;
}

/** The holder's claim on the frames of `art`, seen as it is. */
export function claim(holder: Holder, art: LoadedArt): void {
  if (holder.art === art) return;
  letGo(holder);
  holder.art = art;
  holder.frames = art.frames?.(holder.seen) ?? null;
}

export function letGo(holder: Holder): void {
  holder.frames?.release();
  holder.frames = null;
  holder.art = null;
}
