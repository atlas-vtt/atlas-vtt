import type { Container } from 'pixi.js';
import { MOTION_FAST_MS } from '../../../utils/motion';
import { ValueTransition } from '../../utils/ValueTransition';

/** How long a gauge and its buttons stay lit once the pointer left them: long enough to cross from one to the other. */
const LINGER_MS = 220;

/**
 * A gauge and its - and + as one place under the pointer. `parts` show only while it is on them: four
 * wheels with their buttons always out would be a wall of eight.
 */
export class HoverPlace {
  private readonly fade: ValueTransition;
  private timer: number | null = null;

  /** `onShown` hears whenever the pointer comes to any of it, as it leaves a part (`leaving`), and once it has left all of it. */
  constructor(parts: readonly Container[], private readonly onShown: (shown: boolean, leaving?: boolean) => void) {
    this.fade = new ValueTransition(0, MOTION_FAST_MS, (alpha) => {
      for (const button of parts) {
        if (button.destroyed) continue;
        button.alpha = alpha;
        button.eventMode = alpha > 0.5 ? 'static' : 'none';
      }
    });
    this.reset();
  }

  /** Counts `part` (the gauge, a button) to the place. */
  follow(part: Container): void {
    part.on('pointerover', () => this.show());
    part.on('pointerout', () => this.leave());
  }

  /** Puts them back as they stand without a pointer. */
  reset(): void {
    this.stay();
    this.fade.jumpTo(0);
    this.onShown(false);
  }

  destroy(): void {
    this.stay();
    this.fade.cancel();
  }

  private show(): void {
    this.stay();
    if (this.fade.targetValue !== 1) this.fade.animateTo(1);
    this.onShown(true);
  }

  private leave(): void {
    this.stay();
    // The way from the gauge to its buttons, or from one to the other, leaves neither
    this.onShown(true, true);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.fade.animateTo(0);
      this.onShown(false);
    }, LINGER_MS);
  }

  private stay(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }
}
