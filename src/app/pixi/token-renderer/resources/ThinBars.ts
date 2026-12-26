import { Container, type Ticker } from 'pixi.js';
import type { VisibleResource } from '../../../resources/resourceTypes';
import { ResourceStack, type ResourceSlot } from './ResourceStack';
import { THIN_BAR_HEIGHT } from './ResourceBarView';

/** From one bar to the next, in UI units: they share a rim. */
const PITCH = 4.2;
/** Left free under the lowest, so that it does not touch what stands in the cell below. */
const INSET = 0.3;
/** How much of its token a bar takes, a condition badge at the token's lower left beside it, and the longest there is, in UI units. */
const WIDTH = { share: 0.62, most: 112 } as const;
/** A press beside a bar this thin still counts. */
export const THIN_BAR_SLACK = 1.5;

/**
 * Where the thin bars of `keys` stand, in UI units below the middle of the token's lower edge: at the foot of
 * its cell, which reaches `margin` past a token `size` wide. Its ring has no say: every token may wear
 * another one, or none.
 */
export function thinBarSlots(keys: readonly string[], size: number, margin: number): ResourceSlot[] {
  const width = Math.min(WIDTH.most, size * WIDTH.share);
  const lowest = margin - INSET - THIN_BAR_HEIGHT;
  return keys.map((key, i) => ({ key, kind: 'bar', top: lowest - (keys.length - 1 - i) * PITCH, left: -width / 2, width, height: THIN_BAR_HEIGHT }));
}

/**
 * A token's bars where another token stands right below it: the resting ones, thinner, within its own cell,
 * so that they lie on neither one's face. Most tokens never need them, so they are made once they show.
 */
export class ThinBars {
  readonly view = new Container({ label: 'thinBars', visible: false });
  private readonly bars: ResourceStack;
  private resources: readonly VisibleResource[] = [];
  /** They no longer show what the token has. */
  private stale = true;

  constructor(ticker: Ticker | null) {
    this.bars = new ResourceStack(ticker, true);
    this.view.addChild(this.bars.view);
  }

  /** Has the bars show `resources`; unseen, they hear of it when they next show. */
  update(resources: readonly VisibleResource[], animate: boolean): void {
    this.resources = resources;
    this.stale = true;
    if (this.view.visible) this.write(animate);
  }

  /** Shows them at `alpha`, one for each of `slots`. */
  show(alpha: number, slots: readonly ResourceSlot[]): void {
    this.view.visible = alpha > 0;
    if (!this.view.visible) return;
    this.view.alpha = alpha;
    if (this.stale) this.write(false);
    this.bars.place(slots.map(({ top }) => top), 0, slots[0]?.width ?? 0, 0);
  }

  destroy(): void {
    this.bars.destroy();
    this.view.destroy();
  }

  private write(animate: boolean): void {
    this.stale = false;
    this.bars.update(this.resources, animate);
  }
}
