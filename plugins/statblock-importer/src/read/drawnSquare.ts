import type { Rect } from '../geometry/rect';
import { LEAST_SIDE } from './boxEdit';
import { squareFrom, type PagePoint } from './spreads';

interface PageSize {
  readonly width: number;
  readonly height: number;
}

/**
 * The square whose circle, the token's ring, has its middle at `middle` and its rim at `to`, in page points. At the
 * page's edge it moves inwards and keeps its size, so a creature in the margin gets a whole square too.
 */
function squareAround(middle: PagePoint, to: PagePoint, page: PageSize): Rect {
  const side = Math.min(2 * Math.hypot(to.x - middle.x, to.y - middle.y), page.width, page.height);
  const x0 = Math.min(Math.max(middle.x - side / 2, 0), page.width - side);
  const y0 = Math.min(Math.max(middle.y - side / 2, 0), page.height - side);
  return [x0, y0, x0 + side, y0 + side];
}

/** The square a drag from `origin` to `to` draws: around where it began, or `fromCorner` with a corner there. */
export function drawnSquare(origin: PagePoint, to: PagePoint, page: PageSize, fromCorner: boolean): Rect {
  return fromCorner ? squareFrom(origin, to, page) : squareAround(origin, to, page);
}

/** The square a drag leaves once let go; `null` where the pointer went too little for one: a click with an unsteady hand. */
export function squareLetGo(origin: PagePoint, to: PagePoint, page: PageSize, fromCorner: boolean): Rect | null {
  const rect = drawnSquare(origin, to, page, fromCorner);
  return rect[2] - rect[0] < (fromCorner ? LEAST_SIDE : 2 * LEAST_SIDE) ? null : rect;
}
