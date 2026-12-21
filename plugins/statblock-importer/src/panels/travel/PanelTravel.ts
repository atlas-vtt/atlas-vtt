import type { Rect } from '../panelGeometry';
import { SAMPLES } from '../flight/flightFrames';
import { fitInside, FLIGHT_MS, travelAt } from '../flight/flightPath';
import { PAGES_SHOWN } from '../flight/flightPlaces';
import { MOTION_EASE_OUT, PANEL_EXIT_MS } from '../../ui/kit/motion';
import { groundIn, groundOf, rectIn, takePicture, type GroundLook, type TravelPicture } from './travelPicture';

/** A panel's travel between floating and the whole view takes a book's shortest flight's time, on its spring. */
export const TRAVEL_MS = FLIGHT_MS.least;
/** The panel, laid out at its new size, comes in over its picture as its controls do under the pointer (`$panel-chrome-in`). */
export const HAND_OVER_MS = 120;
/** Frames the panel's new place may take to settle, its pages fitted to it, before the picture sets out anyway. */
const SETTLE_FRAMES = 8;
/** A window that draws no frames (hidden) ends the travel this long after its time. */
const LATE_MS = 400;

/** Where the picture's ground and pages stand. */
interface Pose {
  readonly box: Rect;
  readonly pages: Rect | null;
}

const lerp = (a: number, b: number, share: number): number => a + (b - a) * share;
const between = (a: Rect, b: Rect, share: number): Rect => ({ x: lerp(a.x, b.x, share), y: lerp(a.y, b.y, share), width: lerp(a.width, b.width, share), height: lerp(a.height, b.height, share) });
const same = (a: Rect | null, b: Rect | null): boolean => a === b || (!!a && !!b && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.width - b.width) + Math.abs(a.height - b.height) < 1);

/** The transform that draws a box laid out at `laid` as `to`: scaled each way on its own, from its corner. */
const onto = (laid: Rect, to: Rect, uniform: boolean): string => {
  const sx = laid.width > 0 ? to.width / laid.width : 1;
  const sy = uniform ? sx : laid.height > 0 ? to.height / laid.height : 1;
  return `translate(${to.x - laid.x}px, ${to.y - laid.y}px) scale(${sx}, ${sy})`;
};

/** Fits `to` to `laid`'s shape when the layout switched between one page and two, so the copied pages never overflow. */
const aimPages = (laid: Rect, to: Rect): Rect => {
  if (laid.width <= 0 || laid.height <= 0 || to.width <= 0 || to.height <= 0) return to;
  const ratio = laid.width / laid.height;
  const targetRatio = to.width / to.height;
  return Math.abs(ratio - targetRatio) / targetRatio < 0.05 ? to : fitInside(to, ratio);
};

/** Keyframes of a part laid out at `laid` along the way from `from` to `to`, and its opacity on the way. */
function wayFrames(laid: Rect, from: Rect, to: Rect, uniform: boolean, opacity: ((t: number) => number) | null): Keyframe[] {
  return Array.from({ length: SAMPLES + 1 }, (_, index) => {
    const t = index / SAMPLES;
    const frame: Keyframe = { transform: onto(laid, between(from, to, travelAt(t)), uniform) };
    if (opacity) frame.opacity = opacity(t);
    return frame;
  });
}

/** A ground that comes in over the first half of the way, or goes over the second: never two half-shown grounds over the map. */
const groundOpacity = (from: number, coming: boolean) => (t: number): number => (coming ? lerp(from, 1, Math.min(1, 2 * t)) : lerp(from, 0, Math.max(0, 2 * t - 1)));

/**
 * One panel's travel between floating and the whole view. Set out before the panel changes (`take`), it draws the
 * panel as it stands; once the panel is laid out at its new place, hidden under its picture (`go`), and its pages have
 * fitted it, the picture's ground travels to the new box, its pages to the new pages, both on a book's flight's spring,
 * while the rest of the old panel fades as a panel leaves. Then the panel comes in over it and the picture goes. Only
 * `transform` and `opacity` move, sampled ahead so the compositor runs the way.
 */
export class PanelTravel {
  private readonly picture: TravelPicture;
  private readonly grounds = new Map<HTMLElement, GroundLook>();
  /** Where the copy of the pages is laid out, read once. */
  private pagesLaid: Rect | null = null;
  private pose: Pose;
  private target: Pose | null = null;
  private moving: Animation[] = [];
  private startedAt = 0;
  private handing: Animation | null = null;
  private waiting = 0;
  private late = 0;
  private faded = false;
  private ended = false;

  private constructor(private readonly frame: HTMLElement, layer: HTMLElement, depth: number, private readonly done: () => void) {
    this.picture = takePicture(frame, layer, depth);
    if (this.picture.ground) this.grounds.set(this.picture.ground, groundOf(frame));
    this.pose = { box: this.picture.from, pages: this.picture.pagesFrom };
  }

  /** Draws `frame` as it stands, under its depth in `layer`, before it changes. */
  static take(frame: HTMLElement, layer: HTMLElement, done: () => void): PanelTravel {
    return new PanelTravel(frame, layer, Math.max(0, Number(frame.style.zIndex || 0) - 1), done);
  }

  private get win(): Window | null {
    return this.frame.ownerDocument.defaultView;
  }

  /** The panel stands at its new place: hidden there, it is waited for, and the picture travels to it. */
  go(): void {
    if (this.ended) return;
    this.frame.dataset.travel = '';
    this.picture.element.style.zIndex = String(Math.max(0, Number(this.frame.style.zIndex || 0) - 1));
    this.pagesLaid ??= this.picture.pages ? rectIn(this.picture.pages, this.picture.element.getBoundingClientRect()) : null;
    this.lateIn(TRAVEL_MS + HAND_OVER_MS);
    this.settle();
  }

  /** The panel changed again on the way: from where the picture stands now, to where it stands now. */
  turn(): void {
    if (this.ended) return;
    this.win?.cancelAnimationFrame(this.waiting);
    this.waiting = 0;
    this.pose = this.now();
    // Held where they are, as the new way sets out from there.
    for (const each of this.moving) {
      each.commitStyles();
      each.cancel();
    }
    this.moving = [];
    this.handing?.cancel();
    this.handing = null;
    this.target = null;
    this.go();
  }

  /** Ends it: at once, or, as the panel closes, by freezing where it stands and fading out as a panel leaves. */
  end(how: 'now' | 'fade'): void {
    if (this.ended) return;
    this.ended = true;
    this.win?.cancelAnimationFrame(this.waiting);
    this.win?.clearTimeout(this.late);
    this.handing?.cancel();
    const element = this.picture.element;
    if (how === 'fade' && element.isConnected && typeof element.animate === 'function') {
      // A panel closing on the way stays hidden as it leaves: its frozen picture is what leaves.
      this.frame.dataset.travel = '';
      for (const each of this.moving) each.pause();
      const leaving = element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: PANEL_EXIT_MS, easing: MOTION_EASE_OUT, fill: 'forwards' });
      void leaving.finished.then(() => element.remove(), () => element.remove());
    } else {
      delete this.frame.dataset.travel;
      element.remove();
    }
    this.done();
  }

  /** Where the picture stands now, by the time its way has run. */
  private now(): Pose {
    if (!this.target) return this.pose;
    const share = travelAt(Math.min(1, ((this.win?.performance.now() ?? 0) - this.startedAt) / TRAVEL_MS));
    const pages = this.pose.pages && this.target.pages ? between(this.pose.pages, this.target.pages, share) : this.target.pages ?? this.pose.pages;
    return { box: between(this.pose.box, this.target.box, share), pages };
  }

  /** Waits, frame by frame, until the panel's box and pages stand still at their new place, then sets out for it. */
  private settle(): void {
    const win = this.win;
    if (!win) return this.end('now');
    let last: Pose | null = null;
    let frames = 0;
    const look = (): void => {
      if (this.ended) return;
      const origin = this.picture.element.getBoundingClientRect();
      const pages = this.frame.querySelector(PAGES_SHOWN);
      const now: Pose = { box: rectIn(this.frame, origin), pages: pages ? rectIn(pages, origin) : null };
      const settled = last !== null && same(last.box, now.box) && same(last.pages, now.pages);
      const refitted = same(this.pose.box, now.box) || !this.pose.pages || !now.pages || !same(this.pose.pages, now.pages);
      if ((settled && refitted) || ++frames >= SETTLE_FRAMES) return this.travel(now);
      last = now;
      this.waiting = win.requestAnimationFrame(look);
    };
    this.waiting = win.requestAnimationFrame(look);
  }

  private travel(to: Pose): void {
    const timing: KeyframeAnimationOptions = { duration: TRAVEL_MS, easing: 'linear', fill: 'forwards' };
    const { pages, rest } = this.picture;
    const pagesLaid = this.pagesLaid;
    const pagesFrom = this.pose.pages;
    const pagesTo = pagesLaid && to.pages ? aimPages(pagesLaid, to.pages) : to.pages;
    this.target = { box: to.box, pages: pagesTo };
    this.startedAt = this.win?.performance.now() ?? 0;
    const nextLook = groundOf(this.frame);
    this.ground(nextLook, to.box);
    for (const [element, look] of this.grounds) {
      const shown = Number(getComputedStyle(element).opacity);
      const laid = { x: element.offsetLeft, y: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight };
      this.moving.push(element.animate(wayFrames(laid, this.pose.box, to.box, false, groundOpacity(shown, look === nextLook)), timing));
    }
    const pagesGo = Boolean(pages && pagesLaid && pagesFrom && pagesTo);
    if (pages && pagesLaid && pagesFrom && pagesTo) {
      this.moving.push(pages.animate(wayFrames(pagesLaid, pagesFrom, pagesTo, true, null), timing));
    }
    if (!this.faded) {
      this.faded = true;
      for (const part of pagesGo || !pages ? rest : [...rest, pages]) part.animate([{ opacity: 1 }, { opacity: 0 }], { duration: PANEL_EXIT_MS, easing: MOTION_EASE_OUT, fill: 'forwards' });
    }
    const way = this.moving[0] ?? this.picture.element.animate(null, { duration: TRAVEL_MS });
    void way.finished.then(() => this.handOver(), () => undefined);
  }

  /** The ground of the panel's new look, laid out where it ends, unless the picture has one of that look already. */
  private ground(look: GroundLook, at: Rect): void {
    if ([...this.grounds.values()].includes(look)) return;
    const element = groundIn(this.picture.element, look, at);
    if (!element) return;
    // Over the ground it had, coming in from nothing.
    this.picture.element.insertBefore(element, this.picture.still);
    element.dataset.entering = '';
    this.grounds.set(element, look);
  }

  /** The panel, at its place, comes in over the picture, which then goes. */
  private handOver(): void {
    if (this.ended) return;
    delete this.frame.dataset.travel;
    this.handing = this.frame.animate([{ opacity: 0 }, { opacity: 1 }], { duration: HAND_OVER_MS, easing: MOTION_EASE_OUT });
    void this.handing.finished.then(() => this.end('now'), () => undefined);
  }

  private lateIn(ms: number): void {
    const win = this.win;
    if (!win) return;
    win.clearTimeout(this.late);
    this.late = win.setTimeout(() => this.end('now'), ms + SETTLE_FRAMES * 17 + LATE_MS);
  }
}
