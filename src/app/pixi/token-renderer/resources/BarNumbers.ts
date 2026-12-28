import { Container, Graphics } from 'pixi.js';
import type { ResourceValue } from '../../tokenValueEditor';
import { ResourceBarLabel } from '../../ResourceBarLabel';
import { isDarkTheme } from '../../utils/canvasBadgeColors';
import type { PartBox } from '../../utils/uiParts';

/** From the numbers to the edge of what they may cover, however large they beat, in UI units. */
const REACH = 40;

/**
 * Half of the slash's width, in UI units. A fill that ends within it, at exactly half, would cut the thin
 * stroke lengthwise and nothing of it would read: there it is dark as a whole, which shows on both sides.
 */
const SLASH = 1.2;

/** The numbers once more in white, seen only where the fill lies. */
interface OnFill {
  readonly label: ResourceBarLabel;
  /** Covers the fill. */
  readonly filled: Graphics;
}

/**
 * The numbers across a bar. On a dark theme white ones with a dark edge read on everything. On a light one
 * they are in the theme's ink, and on a deep fill written once more in white, each seen only on its own
 * ground: a number the fill ends in changes colour at that very line, and needs no halo.
 */
export class BarNumbers extends Container {
  private readonly ink = new ResourceBarLabel();
  /** Made when a panel with a deep fill first opens on a light theme: a bar at rest has no numbers to see. */
  private onFill: OnFill | null = null;
  /** Where the white numbers end now; null while there is one set of them. */
  private end: number | null = null;
  /** Writes what the bar shows into a label. */
  private write: (label: ResourceBarLabel) => void = () => undefined;
  private resolution: number | null = null;

  constructor() {
    super({ label: 'barNumbers' });
    this.addChild(this.ink);
  }

  setValue(value: ResourceValue): void {
    this.writeAll((label) => label.setValue(value));
  }

  setFixed(value: number): void {
    this.writeAll((label) => label.setFixed(value));
  }

  setBeat(beat: number): void {
    for (const label of this.labels()) label.setBeat(beat);
  }

  setResolution(resolution: number): void {
    this.resolution = resolution;
    for (const label of this.labels()) label.setResolution(resolution);
  }

  /** Stands in the middle of `well`, `scale` large and `alpha` strong, on a fill that takes `share` of it; `deep` is its colour where that carries white numbers, else null. */
  place(well: PartBox, scale: number, alpha: number, share: number, deep: number | null): void {
    this.alpha = alpha;
    // PIXI draws a part of no alpha like any other, on a map of tokens hundreds of times; the next place that shows it places all of it
    this.renderable = alpha > 0;
    if (alpha === 0) return;
    this.position.y = well.y + well.height / 2;
    this.splitAt(isDarkTheme() || deep === null ? null : well.x + well.width * share);
    if (deep !== null) this.onFill?.label.setGround(deep);
    for (const label of this.labels()) label.scale.set(scale);
  }

  private labels(): ResourceBarLabel[] {
    return this.onFill ? [this.ink, this.onFill.label] : [this.ink];
  }

  private writeAll(write: (label: ResourceBarLabel) => void): void {
    this.write = write;
    for (const label of this.labels()) write(label);
  }

  /** Where white numbers end and dark ones begin; null for one set of numbers across everything. */
  private splitAt(end: number | null): void {
    if (end === this.end) return;
    const wasParted = this.end !== null;
    this.end = end;
    if (end === null) {
      this.ink.mask = null;
      if (this.onFill) this.onFill.label.visible = this.onFill.filled.visible = false;
      return;
    }
    const { label, filled } = this.onFill ??= this.createOnFill();
    const whiteEnd = Math.abs(end) < SLASH ? -SLASH : end;
    filled.clear().rect(whiteEnd - 2 * REACH, -REACH, 2 * REACH, 2 * REACH).fill(0xffffff);
    if (wasParted) return;
    label.visible = filled.visible = true;
    this.ink.setMask({ mask: filled, inverse: true });
  }

  private createOnFill(): OnFill {
    const label = new ResourceBarLabel(true);
    const filled = new Graphics();
    if (this.resolution !== null) label.setResolution(this.resolution);
    this.write(label);
    label.mask = filled;
    this.addChild(label, filled);
    return { label, filled };
  }
}
