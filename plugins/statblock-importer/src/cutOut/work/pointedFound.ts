import { overlapArea, rectArea, type Rect } from '../../geometry/rect';
import { compact, partOf, spread, type CompactMask } from './compactMask';
import type { FoundFigure } from './cutting';
import { within, type PagePlace } from './squarePlace';

/** What was found at a place pointed at, kept in the worker under the place's name (`pointKey`). */
export interface PointedFound {
  /** The square answered, in page points. */
  readonly square: Rect;
  /** The art the figure's masks lie on. */
  readonly place: PagePlace;
  /** `null` where it is all the page gives there, which the square's own cut takes. */
  readonly found: FoundFigure | null;
}

/** A square moved or resized by hand still means the creature pointed at while they share this much of all they cover. */
const SAME = 0.4;

function shared(a: Rect, b: Rect): number {
  const both = overlapArea(a, b);
  return both / (rectArea(a) + rectArea(b) - both);
}

/** The figure pointed at as it lies on the art of `rect`, which shows `area` of the page; `null` where another part of the page is meant by now. */
export function foundIn({ square, place, found }: PointedFound, rect: Rect, area: Rect, width: number, height: number): FoundFigure | null {
  if (!found || shared(square, rect) < SAME) return null;
  const part = within(area, place);
  const moved = (mask: CompactMask): CompactMask => compact(partOf(spread(mask), part, width, height));
  const { given, is, was, seen } = found;
  return { given, is: is && moved(is), was: was && moved(was), ...(seen ? { seen: moved(seen) } : {}) };
}
