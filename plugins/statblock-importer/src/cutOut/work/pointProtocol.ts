import type { PageArt } from '../cutOut';
import type { Place } from '../figure/pointedFigure';
import type { Rect } from '../../geometry/rect';
import type { PagePlace, PageSize } from './squarePlace';

/** What `frameAt` and the worker say of a place of a page pointed at. */

/** The question which creature lies at a place. */
export interface PointRequest {
  /** What names the page as it is shown now: the figure is kept under the key of its square on it (`squareKey`). */
  readonly page: string;
  readonly size: PageSize;
  /** Part of the page, its pixels transferred, and which part it is. */
  readonly art: PageArt;
  readonly place: PagePlace;
  /** In page points. */
  readonly at: Place;
  /** How often the same creature was pointed at before: each time the next of what may be meant is taken. */
  readonly turn: number;
  /** Whether to look for a creature where the page itself does not give one: slow, and in vain in art drawn small. */
  readonly look: boolean;
  /** Take the figure nearest to the place where none lies under it. */
  readonly nearest: boolean;
}

export type PointAnswer =
  /** In page points. */
  | { readonly kind: 'square'; readonly square: Rect }
  /** Print, empty paper, or nothing that looks like a creature. */
  | { readonly kind: 'nothing' }
  /** The page does not tell: it must be looked for. */
  | { readonly kind: 'unsure' };
