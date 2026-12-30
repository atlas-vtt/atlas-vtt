import { overlapArea, rectArea, type Rect } from '../../geometry/rect';
import type { CutPlace } from '../cutChoice';

/** A square moved or resized by hand still means the creature pointed at while they share this much of all they cover. */
const SAME = 0.4;
/** The last squares made: as many as the worker keeps figures. */
const KEPT = 200;

interface Made {
  readonly page: string;
  readonly at: CutPlace;
  readonly square: Rect;
}

const samePlace = (a: CutPlace, b: CutPlace): boolean => a.x === b.x && a.y === b.y && (a.turn ?? 0) === (b.turn ?? 0) && (a.told ?? false) === (b.told ?? false);

/** The squares made for creatures pointed at: the cut from one that was moved is still of the creature found. */
export class PointedSquares {
  private made: readonly Made[] = [];

  keep(page: string, at: CutPlace, square: Rect): void {
    this.made = [{ page, at, square }, ...this.made.filter((each) => each.page !== page || !samePlace(each.at, at))].slice(0, KEPT);
  }

  /** Whether the creature at this place was found. */
  has(page: string, at: CutPlace): boolean {
    return this.made.some((each) => each.page === page && samePlace(each.at, at));
  }

  /** The square whose creature `rect` means: the one made for `at`, or for a square that names no place the nearest; `null` where that is another part of the page. */
  meant(page: string, rect: Rect, at: CutPlace | undefined): Pick<Made, 'at' | 'square'> | null {
    const shared = ({ square }: Made): number => {
      const both = overlapArea(square, rect);
      return both / (rectArea(square) + rectArea(rect) - both);
    };
    const [nearest] = this.made.filter((each) => each.page === page && (!at || samePlace(each.at, at)) && shared(each) >= SAME).sort((a, b) => shared(b) - shared(a));
    return nearest ?? null;
  }
}
