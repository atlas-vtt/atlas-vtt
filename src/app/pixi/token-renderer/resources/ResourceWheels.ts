import { Container, type Ticker } from 'pixi.js';
import type { VisibleResource } from '../../../resources/resourceTypes';
import type { ResourceSlot } from './ResourceStack';
import { ResourceWheelView } from './ResourceWheelView';
import { WHEEL_SIZE, wheelSlot } from './wheelGeometry';

/** The +/- stepper a selected token's wheel gets on its outer side: distance from the wheel and button diameter. */
export const WHEEL_STEPPER = { gap: 3.2, size: 9.35 } as const;
/** What that takes beside the wheel, in UI units. */
export const STEPPER_WINGS = WHEEL_STEPPER.gap + WHEEL_STEPPER.size + 1;

/**
 * A token's wheels beside it: `right` in the units of the anchor `wheelAnchor` gives, `left`
 * in those of its mirror. Each side is a column centred on its anchor, which stands outside
 * everything beside the token. They show only while revealed (`setAlpha`), on hover and
 * selection.
 */
export class ResourceWheels {
  readonly right = new Container({ eventMode: 'none', interactiveChildren: false });
  readonly left = new Container({ eventMode: 'none', interactiveChildren: false });
  private readonly views = new Map<string, ResourceWheelView>();
  private slots: ResourceSlot[] = [];
  private resolution: number | undefined;
  private numberShare = 1;

  constructor(private readonly ticker: Ticker | null) {
    this.setAlpha(0);
  }

  update(resources: readonly VisibleResource[], animate: boolean): void {
    const keys = new Set(resources.map(({ definition }) => definition.key));
    for (const [key, view] of this.views) {
      if (keys.has(key)) continue;
      view.destroy();
      this.views.delete(key);
    }
    this.slots = resources.map((resource) => {
      const slot = wheelSlot(resource.definition.key, resource.slot);
      const view = this.viewFor(slot.key);
      // Reordering the collection's resources can move one to the other side
      (slot.kind === 'wheel-left' ? this.left : this.right).addChild(view.view);
      view.update(resource, slot.left + WHEEL_SIZE / 2, slot.top + WHEEL_SIZE / 2, animate);
      return slot;
    });
  }

  /** Where each wheel sits, for the click areas and steppers; the same at every scale of the anchors. */
  layout(): readonly ResourceSlot[] {
    return this.slots;
  }

  setAlpha(alpha: number): void {
    for (const side of [this.right, this.left]) {
      side.alpha = alpha;
      side.visible = alpha > 0;
    }
  }

  /** The size of the numbers as a share of their usual one. */
  setNumberShare(share: number): void {
    this.numberShare = share;
    for (const view of this.views.values()) view.setNumberShare(share);
  }

  /** Rasterisation resolution of the numbers, also of wheels created later. */
  setResolution(resolution: number): void {
    this.resolution = resolution;
    for (const view of this.views.values()) view.setResolution(resolution);
  }

  destroy(): void {
    for (const view of this.views.values()) view.destroy();
    this.views.clear();
    this.right.destroy();
    this.left.destroy();
  }

  private viewFor(key: string): ResourceWheelView {
    const existing = this.views.get(key);
    if (existing) return existing;
    const view = new ResourceWheelView(this.ticker);
    if (this.resolution !== undefined) view.setResolution(this.resolution);
    view.setNumberShare(this.numberShare);
    this.views.set(key, view);
    return view;
  }
}
