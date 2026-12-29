import { LOOK_SCALE } from '../tokenLooks/lookTypes';

/**
 * The most bytes one picture handed to the API may have: a still (PNG, JPEG, WebP, AVIF, GIF) 16 MiB, a moving one (WebM, an
 * animated GIF, WebP or PNG) 32 MiB. Atlas Online sends what a token wears to every player, phones included.
 */
export const PICTURE_LIMITS = { still: 16 * 1024 * 1024, moving: 32 * 1024 * 1024 } as const;

/** The range of a ring's `span`, in token diameters: 0.5 to 3. */
export const SPAN_LIMITS = LOOK_SCALE;

/**
 * A picture handed to the API: new bytes (PNG, JPEG, WebP, AVIF, GIF or WebM, at most `PICTURE_LIMITS`), which Atlas copies
 * at the call, or a picture already in the vault by its path. A ring keeps a copy beside its file either way. Where a
 * still is asked for (a ring's picture, shape and background), a picture that moves (WebM, an animated GIF, WebP or PNG)
 * is refused.
 */
export type PictureInput = ArrayBuffer | { readonly path: string };

/**
 * The ring a library token wears and its colour. A field left out, or `undefined`, stays as it is; what the GM chose
 * besides in Atlas's ring panel (background, art) always does.
 */
export interface LookInput {
  /** A ring's id (`rings.list`); `null` wears no ring. A ring that is deleted later shows as the default ring. */
  readonly ring?: string | null;
  /**
   * `#rrggbb`, which dyes a ring whose `colouring` is `'recolour'`; white is no colour, `null` goes back to none of its
   * own. A placed token's live colour (`tokens.setColour`) wins over it.
   */
  readonly colour?: string | null;
}

/** The ring and colour a library token has of its own; a field left out where it follows Atlas's default. Frozen. */
export interface LookSummary {
  readonly ring?: string | null;
  readonly colour?: string;
}
