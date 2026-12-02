import type { Texture } from 'pixi.js';

/** One holder's claim on a piece of token art (`TextureCache.hold`). */
export interface ArtHold {
  /** The art, or the placeholder where it cannot be shown. Never rejects. */
  readonly texture: Promise<Texture>;
  /** Whether the holder is seen; a hold starts seen. */
  readonly seen: boolean;
  /**
   * Moving art (a video) plays only while a holder that shows it is seen. What decides which tokens
   * are on screen tells each token's hold here; nothing else does.
   */
  setSeen(seen: boolean): void;
  /** Lets go. Once only. */
  release(): void;
}
