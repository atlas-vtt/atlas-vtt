import { approachZoom, clampStart, clampZoom, glidedStart, zoomedStart } from './spreadZoom';

/**
 * The spread's zoom as it glides, as Atlas's map zooms: each wheel turn moves a goal, and every
 * frame the shown zoom eases toward it around the pointer. While it glides the pages are only
 * scaled and moved (a transform, `show`); the zoom is laid out and rendered sharp once (`commit`),
 * when the glide is there, and the point under the pointer stays where it was through both.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The spread as it is laid out: its view, its content at zoom 1, the zoom laid out and where the content starts in the view. */
export interface SpreadFrame {
  readonly view: Point;
  readonly base: Point;
  readonly zoom: number;
  readonly start: Point;
}

export interface GlideHost {
  readonly frame: () => SpreadFrame;
  /** Committed zoom without querying DOM layout; falls back to `frame().zoom` when omitted. */
  readonly zoom?: () => number;
  /** Scales and moves the laid out pages (`null`: as they are laid out). */
  readonly show: (transform: Transform | null) => void;
  /** Lays the spread out at `zoom`; `laidOut` follows once it is. */
  readonly commit: (zoom: number) => void;
  /** Scrolls the laid out spread so its content starts at `start`. */
  readonly scrollTo: (start: Point) => void;
  readonly reducedMotion: () => boolean;
  readonly requestFrame: (callback: (now: number) => void) => number;
  readonly cancelFrame: (id: number) => void;
  /** Called when the glide's target zoom changes (`null` when reset), so sharp page renders can pre-warm during the glide. */
  readonly onGoal?: (zoom: number | null) => void;
}

/** A move by `x`, `y` and a scale by `scale` about the pages' top left corner. */
export interface Transform {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

interface Shown {
  readonly zoom: number;
  readonly start: Point;
}

/**
 * Where a glide ends: the zoom, and where the content starts there so the point under the pointer
 * stays put as far as the view allows. Fixed when the wheel turns, not followed frame by frame, so
 * the centring of content narrower than its view on the way loses no part of the pointer's place.
 */
type Goal = Shown;

/** The first frame of a glide counts as one frame at 60 Hz. */
const FIRST_FRAME_MS = 1000 / 60;

export class SpreadGlide {
  private shown: Shown | null = null;
  private goal: Goal | null = null;
  /** The zoom committed and not laid out yet. */
  private pending: number | null = null;
  private frameId: number | null = null;
  private last: number | null = null;

  constructor(private readonly host: GlideHost) {}

  /** The zoom shown, gliding or laid out. */
  get zoom(): number {
    return this.shown?.zoom ?? this.host.zoom?.() ?? this.host.frame().zoom;
  }

  /** Zooms by `doublings` around `anchor`, a point of the view. */
  zoomBy(doublings: number, anchor: Point): void {
    const from = this.goal?.zoom ?? this.zoom;
    this.glideTo(clampZoom(from * 2 ** doublings), anchor);
  }

  /** Glides to `zoom`, with the point `at` of the content (at zoom 1) in the view's middle as far as the view allows. */
  show(zoom: number, at: Point): void {
    const target = clampZoom(zoom);
    const { view, base } = this.host.frame();
    this.glide({ zoom: target, start: { x: clampStart(view.x / 2 - at.x * target, view.x, base.x * target), y: clampStart(view.y / 2 - at.y * target, view.y, base.y * target) } });
  }

  /** The zoom shown, or glided to, and the point of the content (at zoom 1) in the view's middle there. */
  place(): { readonly zoom: number; readonly at: Point } {
    const frame = this.host.frame();
    const { zoom, start } = this.goal ?? this.shown ?? frame;
    return { zoom, at: { x: (frame.view.x / 2 - start.x) / zoom, y: (frame.view.y / 2 - start.y) / zoom } };
  }

  /** Moves the shown content by `x`, `y` while it glides; false when nothing glides (the view scrolls itself). */
  panBy(x: number, y: number): boolean {
    if (!this.shown) return false;
    const frame = this.host.frame();
    const moved = (shown: Shown): Shown => ({
      zoom: shown.zoom,
      start: { x: clampStart(shown.start.x - x, frame.view.x, frame.base.x * shown.zoom), y: clampStart(shown.start.y - y, frame.view.y, frame.base.y * shown.zoom) },
    });
    this.shown = moved(this.shown);
    if (this.goal) this.goal = moved(this.goal);
    this.host.show(this.transform(frame));
    return true;
  }

  /**
   * The spread was laid out again at a new zoom, in `before`'s view and at its base. At a zoom it
   * committed, it goes on from where the glide is; at one it was not asked for (a zoom button), it
   * glides there from what it showed, around the view's middle.
   */
  laidOut(before: SpreadFrame): void {
    const frame = this.host.frame();
    if (this.pending !== null) {
      // A zoom committed earlier may be laid out before the last one: the transform makes up the rest.
      if (frame.zoom === this.pending) this.pending = null;
      this.rebase();
      if (this.pending === null && this.goal === null) this.settle();
      return;
    }
    this.shown ??= { zoom: before.zoom, start: before.start };
    this.rebase();
    this.glideTo(frame.zoom, { x: frame.view.x / 2, y: frame.view.y / 2 });
  }

  /** Ends the glide where it is, as laid out: the spread was laid out anew (a resize) and holds its own place. */
  reset(): void {
    this.stopFrames();
    this.shown = null;
    this.goal = null;
    this.pending = null;
    this.host.show(null);
    this.host.onGoal?.(null);
  }

  dispose(): void {
    this.stopFrames();
  }

  private glideTo(target: number, anchor: Point): void {
    const frame = this.host.frame();
    const shown = (this.shown ??= { zoom: frame.zoom, start: frame.start });
    this.glide({
      zoom: target,
      start: {
        x: zoomedStart(shown.start.x, shown.zoom, target, anchor.x, frame.view.x, frame.base.x),
        y: zoomedStart(shown.start.y, shown.zoom, target, anchor.y, frame.view.y, frame.base.y),
      },
    });
  }

  private glide(goal: Goal): void {
    if (!this.shown) {
      const { zoom, start } = this.host.frame();
      this.shown = { zoom, start };
    }
    this.goal = goal;
    this.host.onGoal?.(goal.zoom);
    if (this.host.reducedMotion()) {
      this.step(Infinity);
      return;
    }
    this.frameId ??= this.host.requestFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frameId = null;
    const elapsed = this.last === null ? FIRST_FRAME_MS : now - this.last;
    this.last = now;
    this.step(elapsed);
    if (this.goal !== null) this.frameId = this.host.requestFrame(this.tick);
    else this.last = null;
  };

  private step(elapsed: number): void {
    const shown = this.shown;
    const goal = this.goal;
    if (!shown || goal === null) return;
    const frame = this.host.frame();
    const zoom = approachZoom(shown.zoom, goal.zoom, elapsed);
    const start = {
      x: glidedStart(shown.start.x, shown.zoom, zoom, goal.start.x, goal.zoom),
      y: glidedStart(shown.start.y, shown.zoom, zoom, goal.start.y, goal.zoom),
    };
    this.shown = { zoom, start };
    this.host.show(this.transform(frame));
    if (zoom !== goal.zoom) return;
    this.goal = null;
    if (zoom === frame.zoom && this.pending === null) this.settle();
    else if (zoom !== this.pending) {
      this.pending = zoom;
      this.host.commit(zoom);
    }
  }

  /** The laid out spread scrolled as near the shown one as it goes, the rest made up by the transform. */
  private rebase(): void {
    if (!this.shown) return;
    this.host.scrollTo(this.shown.start);
    this.host.show(this.transform(this.host.frame()));
  }

  private settle(): void {
    if (this.shown) this.host.scrollTo(this.shown.start);
    this.shown = null;
    this.stopFrames();
    this.host.show(null);
  }

  private transform(frame: SpreadFrame): Transform | null {
    if (!this.shown) return null;
    return { x: this.shown.start.x - frame.start.x, y: this.shown.start.y - frame.start.y, scale: this.shown.zoom / frame.zoom };
  }

  private stopFrames(): void {
    if (this.frameId !== null) this.host.cancelFrame(this.frameId);
    this.frameId = null;
    this.last = null;
  }
}
