import { fits, holds, type ShownView } from '../utils/shownView';

/** How long what a view shows must stay as it is before the drawn area around it gets its margin back. */
export const REST_MS = 250;

/**
 * The margin of an area laid while the view moves, as a share of the view on every side: enough
 * that a zoom in, which shrinks the view inside itself, stays in it.
 */
export const TIGHT_MARGIN = 0.05;

/** How the drawn area is laid before a render: kept, laid with its margin, or laid tight around the view. */
export type Lay = 'keep' | 'margin' | 'tight';

/**
 * What the culler does with its area `area` (null draws everything) for the view `shown`. What is
 * shown outside the area is drawn at once, with the margin. An area the view takes up too little of
 * (zoomed in) is narrowed: tight around the view while it moves, since narrowing rebuilds every render
 * group it touches, as long as what stays drawn in it. On a zoom in from the whole map of 1,000 tokens,
 * narrowing with the margin kept about 540 of them and took 31 to 33 ms of one frame; tight keeps what
 * the view holds, about 220. A tight area gets its margin back once the view has rested.
 */
export function nextLay(area: ShownView | null, shown: ShownView, rested: boolean, tight: boolean): Lay {
  if (area === null || shown.camera === null) return area === null && shown.camera === null ? 'keep' : 'margin';
  if (!holds(area.camera, shown.camera) || !holds(area.players, shown.players)) return 'margin';
  if (!fits(area.camera, shown.camera) || !fits(area.players, shown.players)) return rested ? 'margin' : 'tight';
  return tight && rested ? 'margin' : 'keep';
}

/** What a view's rest is measured with: the time, and a render asked for later, which refreshes the culler. */
export interface RestClock {
  now(): number;
  /**
   * Calls `fired` `ms` from now and asks for a render right after it; returns what cancels both. A
   * browser's timer may fire a fraction of a millisecond before `ms` have passed by `now`.
   */
  renderIn(ms: number, fired: () => void): () => void;
}

/** The clock of a view on screen: `requestRender` asks its scheduler for a render. */
export function restClock(requestRender: () => void): RestClock {
  return {
    now: () => performance.now(),
    renderIn: (ms, fired) => {
      const timer = window.setTimeout(() => {
        fired();
        requestRender();
      }, ms);
      return () => window.clearTimeout(timer);
    },
  };
}

const sameBox = (a: ShownView['camera'], b: ShownView['camera']): boolean =>
  a === b || (a !== null && b !== null && a.minX === b.minX && a.minY === b.minY && a.maxX === b.maxX && a.maxY === b.maxY);

/** Tells, from the view read before each render, whether it has rested, and asks for the render that finds it at rest. */
export class ViewRest {
  private last: ShownView | null = null;
  private changedAt = -Infinity;
  /** What cancels the render asked for, while its timer has not fired. */
  private cancel: (() => void) | null = null;
  /** Whether a timer armed for the view's last change fired with no change since: the view counts as rested, however early the timer was. */
  private rang = false;

  constructor(private readonly clock: RestClock) {}

  /** Notes `shown` as read now; whether it has stayed as it is for `REST_MS`. */
  rested(shown: ShownView): boolean {
    const now = this.clock.now();
    if (!this.last || !sameBox(this.last.camera, shown.camera) || !sameBox(this.last.players, shown.players)) {
      this.changedAt = now;
      this.rang = false;
    }
    this.last = shown;
    return this.rang || now - this.changedAt >= REST_MS;
  }

  /** Asks for a render once the view will have rested, unless one is asked for still: the culler finds the view at rest there, or asks again. */
  wake(): void {
    if (this.cancel) return;
    const armedFor = this.changedAt;
    this.cancel = this.clock.renderIn(Math.max(0, armedFor + REST_MS - this.clock.now()), () => {
      this.cancel = null;
      if (this.changedAt === armedFor) this.rang = true;
    });
  }

  /** No render is wanted any more. */
  settle(): void {
    this.cancel?.();
    this.cancel = null;
  }
}
