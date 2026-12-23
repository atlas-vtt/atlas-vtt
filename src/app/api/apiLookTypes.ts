import { LOOK_SCALE, MAX_EFFECTS } from '../tokenLooks/lookTypes';

/**
 * The most bytes one picture handed to the API may have: a still (PNG, JPEG, WebP, AVIF, GIF) 16 MiB, a moving one (WebM, an
 * animated GIF or WebP) 32 MiB. Atlas Online sends what a token wears to every player, phones included.
 */
export const PICTURE_LIMITS = { still: 16 * 1024 * 1024, moving: 32 * 1024 * 1024 } as const;

/** The range of a ring's `span`, an effect's `span` and the art's `scale`, in token diameters: 0.5 to 3. */
export const SPAN_LIMITS = LOOK_SCALE;

/** At most this many effects on one token: 4. */
export const MAX_LOOK_EFFECTS = MAX_EFFECTS;

/**
 * A picture handed to the API: new bytes (PNG, JPEG, WebP, AVIF, GIF or WebM, at most `PICTURE_LIMITS`), which Atlas copies
 * at the call and writes into the vault itself, or a picture already in the vault by its path: a look names it where it
 * lies and follows it when the GM moves it, a ring takes a copy beside its file. Where a still is asked for (a ring's
 * picture, shape and background, a look's background, mask and an effect's `picture`), a picture that moves (WebM, an
 * animated GIF, WebP or PNG) is refused. Atlas trashes only the pictures it wrote itself for a look, once nothing shows
 * them: any other picture a path names is never trashed.
 */
export type PictureInput = ArrayBuffer | { readonly path: string };

/**
 * What lies behind see-through art: a colour (`#rrggbb`), a gradient of two, a still picture, or vellum, in the art's
 * own colour (`true`) or tinted toward `#rrggbb`. Atlas makes the vellum from the token's art as it lies, with its soft
 * shadows, and stores it as a picture; `LookSummary` names that picture and the vellum.
 */
export type LookBackgroundInput =
  | { readonly colour: string }
  | { readonly gradient: readonly [string, string] }
  | { readonly picture: PictureInput }
  | { readonly vellum: true | string };

/** The art drawn whole, in place of the token's cropped picture: a picture, its longer side in token diameters, its offset from the centre in them. */
export interface LookArtInput {
  readonly picture: PictureInput;
  /** Within `SPAN_LIMITS`. 1 fits the square; more reaches past it, while clicks, reach and sight stay on the square. */
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

/**
 * What of the art rises over the ring: `'top'` is its part above the token's centre, turning with the token; a mask is
 * a still laid over the art's whole picture (`art`, else the token's own), opaque where the art rises over the ring.
 */
export type LookOverInput = 'top' | { readonly mask: PictureInput };

/** A picture drawn behind the token or in front of it, centred on it. */
export interface LookEffectInput {
  /** The still, shown wherever the moving picture cannot play (a phone past its limit of playing videos, an iPhone); one that moves is refused. */
  readonly picture: PictureInput;
  /** A moving picture (WebM, an animated GIF or WebP) played in place of the still. Kept with it; this version of Atlas draws the still `picture`. */
  readonly animation?: PictureInput;
  /** Its width in token diameters, within `SPAN_LIMITS`. */
  readonly span: number;
  readonly at: 'behind' | 'front';
  /** Whether the token's colour dyes it, as it dyes a ring. */
  readonly tint?: boolean;
}

/**
 * A change to a token's look. A field left out, or `undefined`, stays as it is; `null` goes back to the level below (a
 * placed token's own change to its library token's, a library token's to Atlas's default), except `ring`,
 * `background` and `over`, where `null` means none, even where the ring brings a background. A `null` or an
 * empty list read from a token (`LookSummary`) means the same handed back. Atlas stores the look as its own data, so it shows for players
 * online, in shared collections and without the plugin that made it.
 */
export interface LookInput {
  /** A ring's id (`rings.list`); `null` wears no ring. A ring that is deleted later shows as the default ring. */
  readonly ring?: string | null;
  /** `#rrggbb`, which dyes a ring whose `colouring` is `'recolour'`; white is no colour. A placed token's live colour (`tokens.setColour`) wins over it. */
  readonly colour?: string | null;
  readonly background?: LookBackgroundInput | null;
  readonly art?: LookArtInput | null;
  readonly over?: LookOverInput | null;
  /**
   * At most `MAX_LOOK_EFFECTS`; the list replaces the one before. An empty list is kept and shows none, also on a placed
   * token whose library token has effects; `null` goes back to the level below.
   */
  readonly effects?: readonly LookEffectInput[] | null;
}

/**
 * A look as Atlas stores it: pictures as vault paths, a field left out where the token follows the level below. Frozen.
 * A picture handed to `TokenEdit.set` that the GM has not saved yet has a `blob:` address in its place and
 * names no file.
 */
export interface LookSummary {
  readonly ring?: string | null;
  readonly colour?: string;
  /**
   * Vellum is a picture Atlas made, with `vellum` its colour (`true`: the art's own); `auto` where it came by itself, with
   * a ring on see-through art and no background chosen, and goes with the ring.
   */
  readonly background?: { readonly colour: string } | { readonly gradient: readonly [string, string] } | { readonly picture: string; readonly vellum?: true | string; readonly auto?: true } | null;
  readonly art?: { readonly picture: string; readonly scale: number; readonly x: number; readonly y: number };
  /** `null`: the art stays inside the ring, also where its library token's rises over it (the ring panel sets it on a placed token). */
  readonly over?: 'top' | { readonly mask: string } | null;
  /** An empty list shows none, also where the library token has effects. */
  readonly effects?: readonly { readonly picture: string; readonly animation?: string; readonly span: number; readonly at: 'behind' | 'front'; readonly tint?: boolean }[];
}
