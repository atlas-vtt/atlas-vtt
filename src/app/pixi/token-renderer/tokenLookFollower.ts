import type { Container } from 'pixi.js';
import { lookSource } from '../../tokenLooks/lookSource';
import type { TokenEntity } from '../../types';
import type { SpriteFactory } from './SpriteFactory';
import { releaseTokenLook } from './tokenArtwork';
import type { TokenGroupContainer } from './types';

export interface TokenLookFollowerDeps {
  /** The tokens drawn now. */
  tokens(): Readonly<Record<string, TokenEntity>>;
  sprite(tokenId: string): TokenGroupContainer | null;
  /** Draws `token`'s look anew on its group. */
  redraw(token: TokenEntity, group: TokenGroupContainer): void;
  /** `group`'s look was drawn anew by itself, a picture of it having arrived: what it covers may have changed. */
  redrawn(group: TokenGroupContainer): void;
}

/**
 * Keeps a view's tokens in their looks: a change of the looks (`lookSource.onChange`) draws again only the tokens it
 * names, and a token whose picture arrived is measured again. Returns what stops it.
 */
export function followTokenLooks(factory: SpriteFactory, deps: TokenLookFollowerDeps): () => void {
  factory.onLookRedrawn = (group) => deps.redrawn(group);
  const stop = lookSource.onChange((change) => {
    for (const token of Object.values(deps.tokens())) {
      const group = deps.sprite(token.id);
      if (group && !group.destroyed && change.touches(token)) deps.redraw(token, group);
    }
  });
  return () => {
    stop();
    factory.onLookRedrawn = undefined;
  };
}

/** Whether what a token's look is drawn from changed between two versions of it. */
export function lookInputsChanged(token: TokenEntity, previous: TokenEntity | undefined): boolean {
  return !previous || token.ringColor !== previous.ringColor || token.showRing !== previous.showRing || token.look !== previous.look || token.assetId !== previous.assetId;
}

/** Lets go of the pictures the looks of every token group in `layer` hold, before the layer is destroyed whole. */
export function releaseTokenLooks(layer: Container): void {
  for (const group of layer.children) releaseTokenLook(group);
}
