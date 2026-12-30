import type { Rect } from '../../geometry/rect';
import type { PageArt } from '../cutOut';
import type { Place } from '../figure/pointedFigure';

/** What `frameAt` and the worker say of a place pointed at. All places are in the pixels of the art handed over. */

/** The question what lies at a place of page art. */
export interface PointRequest {
  /** What names the find in the worker, which keeps the last few for the cuts that follow. */
  readonly key: string;
  readonly art: PageArt;
  readonly at: Place;
  /** The page, in the art's pixels: the square stays within it. */
  readonly page: Rect;
  /** Whether to look for a creature where the page itself does not give one: slow, and in vain in art drawn small. */
  readonly look: boolean;
}

export type PointAnswer =
  /** `seen`: the network found it, and its mask is kept under the key. */
  | { readonly kind: 'square'; readonly square: Rect; readonly seen: boolean }
  /** Print, empty paper, or nothing that looks like a creature. */
  | { readonly kind: 'nothing' }
  /** The page does not tell: it must be looked for. */
  | { readonly kind: 'unsure' };

/** A creature pointed at in other art of the page, of which the art at hand shows the part `area`. */
export interface SeenBefore {
  readonly key: string;
  readonly area: Rect;
}
