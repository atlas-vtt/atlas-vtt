import { Container, type Ticker } from 'pixi.js';
import type { VisibleResource } from '../../../resources/resourceTypes';
import { ResourceBarView } from './ResourceBarView';

/** Where one resource sits on its token, in the units of its anchor; the click areas and +/- controls lay out from it. */
export interface ResourceSlot {
  key: string;
  /** The anchor it hangs from: a bar from the token's bottom edge, a wheel from the anchor on its right, a left wheel from the one on its left. */
  kind: 'bar' | 'wheel' | 'wheel-left';
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * A token's bars below it, stacked top to bottom. One view is kept per resource and
 * updated in place; a view is created or destroyed only when its resource appears
 * or disappears. Where each stands is the HUD's to say (`place`).
 */
export class ResourceStack {
  readonly view = new Container();
  private readonly views = new Map<string, ResourceBarView>();
  /** The keys of the bars shown, top to bottom. */
  private shown: string[] = [];
  private resolution: number | undefined;

  constructor(private readonly ticker: Ticker | null) {}

  get keys(): readonly string[] {
    return this.shown;
  }

  /** Shows `resources` as bars. */
  update(resources: readonly VisibleResource[], animate: boolean): void {
    this.shown = resources.map(({ definition }) => definition.key);
    for (const [key, view] of this.views) {
      if (this.shown.includes(key)) continue;
      view.destroy();
      this.views.delete(key);
    }
    for (const resource of resources) this.barFor(resource.definition.key).update(resource, animate);
  }

  /** Puts the bars' top edges at `tops`, `panel` of the way (0 to 1) from bars over the map, `restWidth` wide and `slim` of the way to slimmer ones on the token's own art, to rows of the panel, `large` of the way to those of a finger's. */
  place(tops: readonly number[], panel: number, restWidth: number, slim: number, large: number): void {
    this.shown.forEach((key, i) => this.views.get(key)?.place(tops[i] ?? 0, panel, restWidth, slim, large));
  }

  /** Rasterisation resolution of the texts, also of views created later. */
  setResolution(resolution: number): void {
    this.resolution = resolution;
    for (const view of this.views.values()) view.setResolution(resolution);
  }

  destroy(): void {
    for (const view of this.views.values()) view.destroy();
    this.views.clear();
    this.view.destroy();
  }

  private barFor(key: string): ResourceBarView {
    const existing = this.views.get(key);
    if (existing) return existing;
    const view = new ResourceBarView(this.ticker);
    if (this.resolution !== undefined) view.setResolution(this.resolution);
    this.views.set(key, view);
    this.view.addChild(view.view);
    return view;
  }
}
