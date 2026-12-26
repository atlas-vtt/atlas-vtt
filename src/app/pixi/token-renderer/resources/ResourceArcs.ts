import { Container, type Ticker } from 'pixi.js';
import type { VisibleResource } from '../../../resources/resourceTypes';
import type { Point } from '../../../types/visionTypes';
import { ResourceArcView } from './ResourceArcView';
import { arcAt, ringArc, type RingArc } from './ringArc';

/**
 * A token's bars where another token stands right below it: thin, along the lower edge of its own ring, so
 * that they lie on neither one's face. Most tokens never need them, so a view is made once it is shown.
 */
export class ResourceArcs {
  readonly view = new Container({ label: 'resourceArcs', visible: false });
  private readonly views = new Map<string, ResourceArcView>();
  private resources: readonly VisibleResource[] = [];
  private arcs: RingArc[] = [];
  private reach = 0;
  private width = 0;
  /** What they show is no longer what the token has. */
  private stale = true;

  constructor(private readonly ticker: Ticker | null) {}

  /** Has the arcs show `resources`; unseen, they hear of it when they next show. */
  update(resources: readonly VisibleResource[], animate: boolean): void {
    this.resources = resources;
    this.stale = true;
    if (this.view.visible) this.draw(animate);
  }

  /** Shows them at `alpha`, `scale` world units to a UI unit, along a ring that reaches `reach` from the token's middle, each as long as a bar `width` wide; both in UI units. */
  show(alpha: number, scale: number, reach: number, width: number): void {
    this.view.visible = alpha > 0;
    if (!this.view.visible) return;
    this.view.alpha = alpha;
    this.view.scale.set(scale);
    if (reach !== this.reach || width !== this.width) this.stale = true;
    this.reach = reach;
    this.width = width;
    if (this.stale) this.draw(false);
  }

  /** The key of the bar at `point`, in UI units from the token's middle; null for none. */
  at(point: Point): string | null {
    return this.resources[arcAt(this.arcs, point)]?.definition.key ?? null;
  }

  /** Lights the bar of `key` in `color`, and no other; null for none. */
  light(key: string | null, color: number): void {
    for (const [resource, view] of this.views) view.light(resource === key ? color : null);
  }

  destroy(): void {
    for (const view of this.views.values()) view.destroy();
    this.views.clear();
    this.view.destroy();
  }

  private draw(animate: boolean): void {
    this.stale = false;
    const keys = new Set(this.resources.map(({ definition }) => definition.key));
    for (const [key, view] of this.views) {
      if (keys.has(key)) continue;
      view.destroy();
      this.views.delete(key);
    }
    this.arcs = this.resources.map((_, i) => ringArc(i, this.reach, this.width));
    this.resources.forEach((resource, i) => this.viewFor(resource.definition.key).update(resource, this.arcs[i]!, animate));
  }

  private viewFor(key: string): ResourceArcView {
    let view = this.views.get(key);
    if (!view) {
      view = new ResourceArcView(this.ticker);
      this.views.set(key, view);
      this.view.addChild(view.view);
    }
    return view;
  }
}
