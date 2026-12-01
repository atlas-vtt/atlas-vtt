import type { Box } from '../../vision/polygonBounds';
import { boxesMeet, CULL_MARGIN, grownBox, type ShownView } from '../utils/shownView';
import { nextLay, TIGHT_MARGIN, ViewRest, type RestClock } from './ViewRest';

/** How many times its size the view may grow (zooming out) and still lie in the drawn area. */
const ZOOM_OUT_HEADROOM = 1 + 2 * CULL_MARGIN;

/** Which pictures draw a kind of item: the canvas's alone (the GM's marks), or every picture, the players' frame and a picture of the scene too. */
export type CulledIn = 'canvas' | 'pictures';

/** A kind of item the culler decides for: where each item is filed, and how it is drawn or left out. */
export interface CulledItems {
  readonly drawnIn: CulledIn;
  /** The ids whose boxes meet `box`. */
  touching(box: Box): Iterable<string>;
  keys(): Iterable<string>;
  /**
   * Draws `id`, or leaves it out of every picture and of the pointer's walk: through `renderable`,
   * which PIXI's event boundary skips with its subtree, where it walks a `culled` one.
   */
  cull(id: string, culled: boolean): void;
  /**
   * World pixels an item is drawn past its box, for what keeps its size on screen and is filed by
   * its point: as far as it reaches once the view is zoomed out `zoomOut` times from now.
   */
  reach?(zoomOut: number): number;
  /** Items were drawn or left out: what is laid out over the drawn ones alone (the pins' names) is laid out again. */
  culled?(): void;
}

/** Hears an item come into the drawn area (`shown`) or leave it. */
export type ShownListener = (id: string, shown: boolean) => void;

/** What the owner of an index tells the culler, and asks of it. */
export interface CulledKind {
  /** `id` is filed at `box` now, new or moved: it is drawn or left out at once. */
  placed(id: string, box: Box): void;
  /** `id` left the index; its object is left as it is, as an exit plays out. */
  removed(id: string): void;
  /** Every id left the index, as at a map change. */
  cleared(): void;
  /** Whether `id` lies in the drawn area. */
  shows(id: string): boolean;
  watch(listener: ShownListener): () => void;
  /** No longer decides for the kind: every item is drawn again. */
  release(): void;
}

/** The drawn area: the shown parts, each grown by the margin. Null draws everything. */
type Area = ShownView | null;

const contains = (outer: Box, inner: Box): boolean => inner.minX >= outer.minX && inner.minY >= outer.minY && inner.maxX <= outer.maxX && inner.maxY <= outer.maxY;

class Kind implements CulledKind {
  /** Every id placed and not removed. */
  private readonly known = new Set<string>();
  /** The ids in the drawn area; the rest of `known` is left out. */
  private inside = new Set<string>();
  /** Ids drawn for a picture under way though they lie outside the drawn area. */
  private readonly lent = new Set<string>();
  private readonly listeners = new Set<ShownListener>();

  constructor(private readonly items: CulledItems, private area: () => Area, private readonly forget: (kind: Kind) => void) {
    for (const id of items.keys()) {
      this.known.add(id);
      this.inside.add(id);
    }
  }

  placed(id: string, box: Box): void {
    const shown = this.meets(box, this.area());
    if (!this.known.has(id)) {
      this.known.add(id);
      if (shown) this.enter(id);
      else this.items.cull(id, true);
    } else if (shown !== this.inside.has(id)) {
      if (shown) this.enter(id);
      else this.leave(id);
    } else {
      return;
    }
    this.items.culled?.();
  }

  removed(id: string): void {
    if (!this.known.delete(id)) return;
    this.lent.delete(id);
    if (this.inside.delete(id)) this.tell(id, false);
  }

  cleared(): void {
    const inside = [...this.inside];
    this.known.clear();
    this.inside.clear();
    this.lent.clear();
    for (const id of inside) this.tell(id, false);
  }

  shows(id: string): boolean {
    return this.inside.has(id);
  }

  watch(listener: ShownListener): () => void {
    this.listeners.add(listener);
    return (): void => {
      this.listeners.delete(listener);
    };
  }

  release(): void {
    this.forget(this);
    for (const id of this.known) {
      if (this.inside.has(id)) continue;
      this.items.cull(id, false);
      this.tell(id, true);
    }
    this.known.clear();
    this.inside.clear();
    this.lent.clear();
    this.listeners.clear();
    this.items.culled?.();
  }

  /** Draws what `area` holds and leaves out the rest. */
  settle(area: Area): void {
    const next = this.within(area);
    let changed = false;
    for (const id of this.inside) {
      if (next.has(id)) continue;
      this.leave(id);
      changed = true;
    }
    for (const id of next) {
      if (this.inside.has(id)) continue;
      this.enter(id);
      changed = true;
    }
    if (changed) this.items.culled?.();
  }

  /** Draws everything `box` holds (everything for null) for a picture under way, until the returned function. */
  lend(box: Box | null): () => void {
    if (this.items.drawnIn === 'canvas') return () => undefined;
    const ids = box === null ? this.known : this.within({ camera: box, players: null });
    const lent: string[] = [];
    for (const id of ids) {
      if (this.inside.has(id) || this.lent.has(id) || !this.known.has(id)) continue;
      this.lent.add(id);
      this.items.cull(id, false);
      lent.push(id);
    }
    if (lent.length > 0) this.items.culled?.();
    return (): void => {
      let changed = false;
      for (const id of lent) {
        if (!this.lent.delete(id) || this.inside.has(id) || !this.known.has(id)) continue;
        this.items.cull(id, true);
        changed = true;
      }
      if (changed) this.items.culled?.();
    };
  }

  /** The known ids that `area` draws: every one for null. */
  private within(area: Area): Set<string> {
    if (area === null) return new Set(this.known);
    const found = new Set<string>();
    const reach = this.reach();
    for (const part of this.parts(area)) {
      for (const id of this.items.touching(reach > 0 ? grownBox(part, { world: reach }) : part)) if (this.known.has(id)) found.add(id);
    }
    return found;
  }

  private meets(box: Box, area: Area): boolean {
    if (area === null) return true;
    const reach = this.reach();
    const grown = reach > 0 ? grownBox(box, { world: reach }) : box;
    return this.parts(area).some((part) => boxesMeet(part, grown));
  }

  /** The parts of `area` that draw this kind: the players' frame shows none of the canvas's own marks. */
  private parts(area: ShownView): Box[] {
    const parts = this.items.drawnIn === 'canvas' ? [area.camera] : [area.camera, area.players];
    return parts.filter((part): part is Box => part !== null);
  }

  /** What an item may be drawn past its box until the area is laid anew: after zooming out as far as the area allows. */
  private reach(): number {
    const reach = this.items.reach?.(ZOOM_OUT_HEADROOM) ?? 0;
    return reach > 0 && Number.isFinite(reach) ? reach : 0;
  }

  private enter(id: string): void {
    this.inside.add(id);
    if (!this.lent.delete(id)) this.items.cull(id, false);
    this.tell(id, true);
  }

  private leave(id: string): void {
    this.inside.delete(id);
    this.lent.delete(id);
    this.items.cull(id, true);
    this.tell(id, false);
  }

  private tell(id: string, shown: boolean): void {
    for (const listener of this.listeners) listener(id, shown);
  }
}

/**
 * Decides which items of a map view are drawn: those whose boxes meet the area around what its
 * pictures show, the GM's camera and the player window's frame, each grown by `CULL_MARGIN`. The
 * area stays as it is while what is shown lies inside it, so panning draws nothing anew; once the
 * view leaves it (`refresh`, right before each render) it is laid around the view again and only
 * what crossed its edge is drawn or left out; once the view takes up too little of it (zoomed in),
 * it is narrowed, tight around the view while that moves (`nextLay`). Items say where they are as
 * they move (`placed`).
 * A picture rendered for a part of the world outside the area has all of it drawn while it
 * renders (`showFor`). Whether an item is drawn decides nothing else: its light, sight and rules
 * read the scene, never this.
 */
export class ViewCuller {
  private area: Area = null;
  /** Whether the shown view was read since the culler was made: until then everything is drawn. */
  private read = false;
  private readonly kinds = new Set<Kind>();
  private readonly rest: ViewRest | null;
  /** Whether the area was laid tight around a view in motion: its margin comes back once the view rests. */
  private tight = false;

  /**
   * `shown` reads what the view's pictures show now; a null camera (not yet laid out) draws everything.
   * Without a `clock` the view counts as resting: the area is always laid with its margin.
   */
  constructor(private readonly shown: () => ShownView, clock?: RestClock) {
    this.rest = clock ? new ViewRest(clock) : null;
  }

  /** Decides for `items` from now on; those outside the drawn area are left out at once. */
  track(items: CulledItems): CulledKind {
    const kind = new Kind(items, () => this.area, (gone) => this.kinds.delete(gone));
    this.kinds.add(kind);
    kind.settle(this.area);
    return kind;
  }

  /** Reads what is shown and lays the area around it again where it no longer serves (`nextLay`). */
  refresh(): void {
    const shown = this.shown();
    const rested = this.rest?.rested(shown) ?? true;
    const lay = this.read ? nextLay(this.area, shown, rested, this.tight) : 'margin';
    if (lay !== 'keep') {
      this.read = true;
      this.tight = lay === 'tight';
      const share = this.tight ? TIGHT_MARGIN : CULL_MARGIN;
      this.area = shown.camera === null ? null : {
        camera: grownBox(shown.camera, { share }),
        players: shown.players && grownBox(shown.players, { share }),
      };
      for (const kind of this.kinds) kind.settle(this.area);
    }
    if (this.tight) this.rest?.wake();
    else this.rest?.settle();
  }

  /**
   * A picture of `box` (null: of all of the scene) renders right now: everything it holds is drawn
   * until the returned function, which leaves out again what lies outside the drawn area.
   */
  showFor(box: Box | null): () => void {
    const area = this.area;
    // What the drawn area holds is drawn already: the players' frame, a picture of the view itself.
    if (area === null || (box !== null && [area.camera, area.players].some((part) => part !== null && contains(part, box)))) return () => undefined;
    const restores = [...this.kinds].map((kind) => kind.lend(box));
    return (): void => {
      for (const restore of restores) restore();
    };
  }

  /** Draws every item again and decides for none from now on. */
  destroy(): void {
    this.rest?.settle();
    for (const kind of [...this.kinds]) kind.release();
  }
}
