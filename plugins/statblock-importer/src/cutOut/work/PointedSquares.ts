import { overlapArea, rectArea, type Rect } from '../../geometry/rect';
import type { FoundSquare } from './frameAt';
import type { SeenBefore } from './pointProtocol';

type Seen = NonNullable<FoundSquare['seen']>;

/** As many as the worker keeps the finds of. */
const KEPT = 4;
/** A square moved or resized by hand still means the creature pointed at while they share this much of all they cover. */
const SAME = 0.4;

/** The squares made for creatures pointed at, by the page: the cut from one starts from the creature found. */
export class PointedSquares {
  private made: readonly { readonly page: string; readonly square: Rect; readonly seen: Seen }[] = [];

  keep(page: string, square: Rect, seen: Seen): void {
    this.made = [{ page, square, seen }, ...this.made].slice(0, KEPT);
  }

  /** What was seen for the square nearest `rect`, with `area`, the part of the page the cut is made from, in the pixels it was seen in. */
  under(page: string, rect: Rect, area: Rect): { readonly seen?: SeenBefore } {
    const shared = (square: Rect): number => {
      const both = overlapArea(square, rect);
      return both / (rectArea(square) + rectArea(rect) - both);
    };
    const [near] = this.made.filter((each) => each.page === page && shared(each.square) >= SAME).sort((a, b) => shared(b.square) - shared(a.square));
    if (!near) return {};
    const { key, area: [x, y], scale } = near.seen;
    return { seen: { key, area: [(area[0] - x) * scale, (area[1] - y) * scale, (area[2] - x) * scale, (area[3] - y) * scale] } };
  }
}
