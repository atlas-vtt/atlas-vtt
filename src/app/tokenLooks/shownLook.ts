import type { AssetRef } from '../online/protocol/asset.ts';
import type { RingOpening } from './lookTypes';
import type { OverArc } from './overArc';

/**
 * A picture a drawer can load: a built-in ring's by its id, a file of the vault by its path, or, on the players'
 * page, an asset the table sent, by its reference. Drawers hand it unread to their look source.
 */
export type PictureRef =
  | { readonly kind: 'built-in'; readonly ringId: string }
  | { readonly kind: 'vault'; readonly path: string }
  | { readonly kind: 'asset'; readonly ref: AssetRef };

/** The ring a token shows, complete: nothing of it needs the vault's rules any more. */
export interface ShownRing {
  readonly id: string;
  readonly builtIn: boolean;
  readonly picture: PictureRef;
  readonly animation: PictureRef | null;
  readonly opening: RingOpening;
  /** The picture's height by its width. */
  readonly aspect: number;
  /** Where an opening that is no circle shows the art, laid over the ring's picture. */
  readonly shape: PictureRef | null;
  /** Its width in token diameters, held to `LOOK_SCALE`. */
  readonly span: number;
  /** Whether the token's colour dyes it. */
  readonly recolours: boolean;
  /** What it brings to lie behind the art, unless the token says otherwise. */
  readonly background: PictureRef | null;
}

export type ShownBackground =
  | { readonly kind: 'colour'; readonly colour: string }
  | { readonly kind: 'gradient'; readonly colours: readonly [string, string] }
  | { readonly kind: 'picture'; readonly picture: PictureRef };

/** The art: the token's own (`picture` null; `scale` 1 as Atlas always drew it) or a whole picture, its longer side in token diameters; its offset in them. */
export interface ShownArt {
  readonly picture: PictureRef | null;
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

export type ShownOver = { readonly kind: 'arc'; readonly arc: OverArc } | { readonly kind: 'mask'; readonly mask: PictureRef };

export interface ShownEffect {
  readonly picture: PictureRef;
  readonly animation: PictureRef | null;
  readonly span: number;
  readonly at: 'behind' | 'front';
  readonly tinted: boolean;
}

/**
 * Everything a drawer needs to draw one token, free of the vault's rules: what `resolveShownLook`
 * makes of a placed token, its library token and the defaults. Equal looks are not always one
 * object, but a source hands out the same object for a token while nothing it depends on changed.
 */
export interface ShownLook {
  readonly ring: ShownRing | null;
  /** The live colour, `#rrggbb`; null for none (white is none). */
  readonly colour: string | null;
  readonly background: ShownBackground | null;
  readonly art: ShownArt;
  readonly over: ShownOver | null;
  /** Drawn with depth on the canvas; what draws without a view moving over it shows it flat. */
  readonly depth: boolean;
  /** Behind ones first; at most `MAX_EFFECTS`. */
  readonly effects: readonly ShownEffect[];
}

/** What a change of the looks means for the tokens drawn: all of them again, or those `touches` names. */
export interface LookChange<Token> {
  readonly all: boolean;
  touches(token: Token): boolean;
}

/**
 * Where drawers take looks from: on the GM's side the vault's library and settings, on the players'
 * page what the table sent. Asked while drawing, so it answers at once.
 */
export interface LookSource<Token> {
  shownLook(token: Token): ShownLook;
  /** The ring a token without any choice wears; null where the default is none. */
  defaultRing(): ShownRing | null;
  /** An address to load `picture` from; null while it cannot be loaded (a file not there yet). */
  pictureUrl(picture: PictureRef): string | null;
  /** Calls `listener` whenever a look may have changed; returns what stops it. */
  onChange(listener: (change: LookChange<Token>) => void): () => void;
}
