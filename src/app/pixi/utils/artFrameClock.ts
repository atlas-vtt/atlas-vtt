import type { Ticker } from 'pixi.js';
import { animationFrameDue, frameTime, slotsOf } from './animationFrames';

/** What the clock reads of a view's ticker: its display frames and their time. */
export type FrameTicker = Pick<Ticker, 'add' | 'remove' | 'lastTime' | 'elapsedMS'>;

/**
 * When moving token art (videos, animated images) shows a new frame: on the map's one animation
 * clock (`animationFrameDue`) at `fps` frames a second (the quality's 30 / 15 / 10; 0 holds every
 * picture), so its frame shares a render with a flickering light's, the liquids' and the
 * weather's. Art decodes at its own rate and keeps only its newest frame; on a frame of the clock
 * each piece of art that has a new one shows it, and all of them together ask for one render.
 * The clock is on the ticker only while some art follows it.
 */
export class ArtFrameClock {
  private readonly followers = new Set<() => boolean>();
  private last: number | null = null;

  constructor(private readonly ticker: FrameTicker, private readonly fps: () => number, private readonly requestRender: () => void) {}

  /** Calls `show` on every frame of the clock until the returned function stops it; `show` answers whether it put a new frame on its texture. */
  follow(show: () => boolean): () => void {
    this.followers.add(show);
    if (this.followers.size === 1) this.ticker.add(this.tick);
    return () => {
      if (!this.followers.delete(show) || this.followers.size > 0) return;
      this.ticker.remove(this.tick);
      this.last = null;
    };
  }

  private readonly tick = (): void => {
    const fps = this.fps();
    const now = frameTime(this.ticker);
    if (!(fps > 0) || !animationFrameDue(now, this.last, slotsOf(1000 / fps))) return;
    // Taken whether or not a frame is new, so art decoded later in this slot waits for the next one instead of rendering on its own.
    this.last = now;
    let shown = false;
    for (const show of this.followers) shown = show() || shown;
    if (shown) this.requestRender();
  };
}
