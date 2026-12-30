import { overlapArea, rectArea, type Rect } from '../../geometry/rect';

/** A square moved or resized by hand still means the creature pointed at while they share this much of all they cover. */
const SAME = 0.4;
/** The last squares made, all books together: more than a GM moves about at a time. */
const KEPT = 8;

/** The squares made for creatures pointed at: the cut from one that was moved is still of the creature found. */
export class PointedSquares {
  private made: readonly { readonly page: string; readonly square: Rect }[] = [];

  keep(page: string, square: Rect): void {
    this.made = [{ page, square }, ...this.made].slice(0, KEPT);
  }

  /** The square made nearest to `rect`; `null` where none is near, or `rect` is one itself. */
  near(page: string, rect: Rect): Rect | null {
    const shared = (square: Rect): number => {
      const both = overlapArea(square, rect);
      return both / (rectArea(square) + rectArea(rect) - both);
    };
    const [nearest] = this.made.filter((each) => each.page === page && shared(each.square) >= SAME).sort((a, b) => shared(b.square) - shared(a.square));
    return nearest && shared(nearest.square) < 1 ? nearest.square : null;
  }
}
