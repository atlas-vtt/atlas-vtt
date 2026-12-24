import type { Container } from 'pixi.js';
import type { TokenEntity } from '../../types';
import type { ArtHold } from './art/artHold';

/**
 * A token's root container. `SpriteFactory` attaches the metadata when it
 * builds the container, so every token container in the renderer carries it.
 */
export interface TokenGroupContainer extends Container {
  tokenId: string;
  tokenData: TokenEntity;
  /** Rendered diameter in world pixels. */
  tokenSize: number;
  /** Image path whose texture this group holds in the `TextureCache`. */
  artPath: string;
  /** The group's hold on that art, which it lets go of when it is freed. */
  artHold: ArtHold;
  strokeWidth: number;
}

/** How far a selected token's bars stand out, in world units: to either side of its centre, and below its bottom edge. */
export interface BarsSpan {
  readonly halfWidth: number;
  readonly reach: number;
  /** How far name and bars reach up over it, where another token stands right below. */
  readonly rise?: number;
  /** The handles on its ring, by their middles from its own: the selection's ring passes behind them. */
  readonly handles: readonly { readonly x: number; readonly y: number; readonly radius: number }[];
}
