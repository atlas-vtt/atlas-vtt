import type { PictureInput } from './apiLookTypes';
import type { Remove } from './apiTypes';

/**
 * Where a ring leaves the art visible: a circle, in fractions of the ring picture's half width, from the picture's centre
 * (`y` below it). `x` lies within -1 to 1, `y` within the picture: as far as its height by its width, up or down.
 */
export interface RingOpeningSummary {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** With a `shape`: how far the whole opening reaches from that centre, in the same unit, whichever side is most. */
  readonly reach?: number;
}

/** A ring a token can wear: one that comes with Atlas, or one of the vault's own (`atlas-vtt/rings/`). Frozen. */
export interface RingSummary {
  /** What a look names it by (`LookInput.ring`). Built-in ones start with `atlas:`. */
  readonly id: string;
  readonly name: string;
  readonly tags: readonly string[];
  readonly builtIn: boolean;
  /** It has a moving picture beside its still. */
  readonly animated: boolean;
  readonly opening: RingOpeningSummary;
  /** The picture's height by its width. */
  readonly aspect: number;
  /** The picture's width in token diameters: 1 fits the square, more reaches past it. */
  readonly span: number;
  /** `'recolour'`: a token's colour dyes it. */
  readonly colouring: 'recolour' | 'none';
  readonly author?: string;
  readonly licence?: string;
  /** The name the plugin that added it gave it (`NewRing.source`), or the file an import made it from. */
  readonly source?: string;
  /** Its still picture, as an address a page can draw. */
  readonly picture: string;
  /** Its shape (an opening that is no circle), as an address a page can draw. */
  readonly shape?: string;
  /** What it brings to lie behind the art, as an address a page can draw. */
  readonly background?: string;
}

/** The longest name of a ring, the most tags it has and the longest tag; longer is refused. */
export const RING_TEXT_LIMITS = { name: 120, tags: 20, tag: 60 } as const;

/** A ring a plugin adds to the vault. It is the vault's own from then on: it stays when the plugin goes. */
export interface NewRing {
  /** At most `RING_TEXT_LIMITS.name` characters. */
  readonly name: string;
  /** The still picture, which must be see-through where the art shows; one that moves is refused. */
  readonly picture: PictureInput;
  /** A moving picture (WebM, an animated GIF or WebP) played in place of the still where it can play. Kept with it; this version of Atlas draws the still `picture`. */
  readonly animation?: PictureInput;
  readonly tags?: readonly string[];
  /**
   * Where the art shows, in fractions of the picture's half width from its centre. Left out, Atlas finds it from the
   * picture's transparency, as its own import does, and with it `span`, the proportions and a `shape` for an opening
   * that is no circle; a picture without a see-through opening is then refused.
   */
  readonly opening?: RingOpeningSummary;
  /** For an opening that is no circle: a still as large as the ring's, opaque where the art may show. */
  readonly shape?: PictureInput;
  /** Within `SPAN_LIMITS`. Left out: what was found, else 1. */
  readonly span?: number;
  /** Left out: `'recolour'`. */
  readonly colouring?: 'recolour' | 'none';
  /** A still behind the art that the ring brings along, as a Foundry ring set does. */
  readonly background?: PictureInput;
  readonly author?: string;
  readonly licence?: string;
  /**
   * The plugin's own name for this ring. Adding a ring with a `source` an own ring has already changes that ring in
   * place, keeping its id, so tokens that wear it keep wearing it. Start it with the plugin's id: an import names its
   * rings by their file names.
   */
  readonly source?: string;
}

/** What to change on a ring; a field left out stays. A new picture replaces the one before; `null` takes an optional one away. */
export type RingChange = {
  readonly [K in keyof NewRing]?: K extends 'animation' | 'shape' | 'background' ? NewRing[K] | null : NewRing[K];
};

/** The rings a token can wear, and the vault's own that plugins add. */
export interface RingsApi {
  /**
   * Built-in rings first, then the vault's own by name; an own ring is listed once its file and its picture are both in the
   * vault. Right after Atlas starts, the vault's own may not be read yet: `list` answers with the rings known then, and
   * `onChange` tells when the rest are there. `add`, `update`, `remove` and a look that names a ring wait for them.
   */
  readonly list: () => readonly RingSummary[];
  /** The ring a token without a choice wears; null where the GM chose none. */
  readonly defaultId: () => string | null;
  /**
   * Writes the ring and its pictures into the vault and resolves with it as `list` names it. Rejects what is no ring,
   * pictures past `PICTURE_LIMITS`, and a picture without an opening where none was given; nothing is written then.
   */
  readonly add: (ring: NewRing) => Promise<RingSummary>;
  /** Changes an own ring in place; null where no ring has that id. Rejects a built-in ring, and one a newer Atlas wrote. */
  readonly update: (id: string, change: RingChange) => Promise<RingSummary | null>;
  /** Puts an own ring and its pictures in the vault's trash. Tokens that wore it show the default ring. An id of no own ring does nothing. */
  readonly remove: (id: string) => Promise<void>;
  /** Calls `listener` whenever a ring came, changed or went: also when Atlas has read the vault's own after its start, and through sync from another device. */
  readonly onChange: (listener: () => void) => Remove;
}
