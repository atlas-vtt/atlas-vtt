/**
 * A token's look as files hold it: rings (`atlas-vtt/rings/<id>.json`, with their pictures beside them)
 * and the look a token names them by. Every field is optional where a file may lack it; a reader
 * (`readLook.ts`) drops what it cannot use and keeps what a newer Atlas added.
 */

import type { OverArc } from './overArc';

/**
 * Where a ring leaves the art visible: a circle in fractions of the ring picture's half width,
 * from the picture's centre (`y` below it, negative above).
 */
export interface RingOpening {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** With a `shape`: how far the whole opening reaches from that centre, up, down or to a side, whichever is most. */
  readonly reach?: number;
}

/** A ring, built in or the vault's own. Pictures are file names beside the ring's file. */
export interface Ring {
  /** `atlas:iron` … for the built-in rings, a random id for own ones; the file is named after it. */
  readonly id: string;
  readonly name: string;
  readonly tags?: readonly string[];
  readonly picture: string;
  /** A moving picture; the still `picture` always exists beside it. */
  readonly animation?: string;
  /** The picture's height by its width; absent for a square one. */
  readonly aspect?: number;
  readonly opening: RingOpening;
  /**
   * For an opening that is no circle (a shield, an arch): a picture laid over the ring's own, opaque
   * where the art may show. `opening` is then the largest circle inside it.
   */
  readonly shape?: string;
  /** The picture's width in token diameters: 1 fits the square, up to `LOOK_SCALE.max`. */
  readonly span: number;
  /** Whether a token's colour dyes the ring. */
  readonly colouring: 'recolour' | 'none';
  /** A picture behind the art that a ring set brings along. */
  readonly background?: string;
  readonly source?: string;
  readonly author?: string;
  readonly licence?: string;
}

/** Vellum's colour: the art's own (`true`), or `#rrggbb` that its hue follows. */
export type Vellum = true | string;

/**
 * What lies behind see-through art. Vellum is a picture Atlas made of it and the art's shadows (`vellum` says in what
 * colour), so every reader that knows pictures draws it, and the panel knows what to make anew. `auto` marks vellum
 * that came by itself with a ring (nobody chose a background): it is drawn only while the token wears a ring.
 */
export type LookBackground =
  | { colour: string }
  | { gradient: [string, string] }
  | { picture: string; vellum?: Vellum; auto?: true };

/** The art as drawn: a whole picture (vault path), its longer side in token diameters and its offset from the centre. */
export interface LookArt {
  picture: string;
  scale: number;
  x: number;
  y: number;
}

/** What of the art rises over the ring: a slice around the token's centre (`OverArc`; `top` is its upper half), or what a painted mask over the art's picture (vault path) keeps. */
export type LookOver = 'top' | OverArc | { mask: string };

/** A picture drawn behind the token or in front of it, `span` token diameters wide. */
export interface LookEffect {
  picture: string;
  animation?: string;
  span: number;
  at: 'behind' | 'front';
  /** Whether the token's colour dyes it. */
  tint?: boolean;
}

/**
 * A token's look: on a library token, and on a placed one only what was changed on it. An absent
 * field follows the level below (placed over library over the defaults).
 */
export interface TokenLook {
  /** A ring's id; `null` wears none; absent follows the default ring. */
  ring?: string | null;
  /** `#rrggbb`; white is no colour. A placed token's `ringColor` wins over it. */
  colour?: string;
  /** `null` shows none, also where the ring brings one. */
  background?: LookBackground | null;
  art?: LookArt;
  /** `null` keeps the art inside the ring, also where the library token's rises over it. */
  over?: LookOver | null;
  /** Drawn with depth: the art stands out of its ring as the view moves. `false` keeps it flat, also where the library token has depth. */
  depth?: boolean;
  /** At most `MAX_EFFECTS` are drawn. */
  effects?: LookEffect[];
}

/** The range of a ring's span and an effect's span, in token diameters. */
export const LOOK_SCALE = { min: 0.5, max: 3 } as const;

/**
 * The range of whole art's scale, in token diameters, and the farthest its middle lies from the token's: wider than a
 * ring's span, since a head that fills the ring brings a whole figure along, which the ring cuts.
 */
export const ART_SCALE = { min: 0.5, max: 6 } as const;

export const MAX_EFFECTS = 4;

/** Anything that carries a look and the ring switch older versions read. */
export interface LookHolder {
  readonly look?: TokenLook | undefined;
  readonly showRing?: boolean | undefined;
}
