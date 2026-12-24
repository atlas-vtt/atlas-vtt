/**
 * The wheel turning a book's pages, one turn per gesture: the events of one gesture (a mouse's notch, a trackpad's
 * swipe and the inertia after it) come within `GESTURE_GAP_MS` of each other, and their sum turns the spread once it
 * passes `TURN_PIXELS`; the rest of the gesture turns nothing. A gesture that began where the spread could still pan
 * that way only pans: once the pan reached the page's end, the next gesture turns. Pure.
 */

/** Quiet between two wheel events that ends a gesture: longer than a trackpad's inertia leaves between its events. */
export const GESTURE_GAP_MS = 180;
/** Wheel pixels a gesture moves to turn: less than one notch of a mouse's wheel, more than a trackpad's twitch. */
export const TURN_PIXELS = 48;

export class WheelTurns {
  private last = Number.NEGATIVE_INFINITY;
  private moved = 0;
  private spent = false;
  private turns = true;

  /**
   * A wheel event `pixels` down at `at` ms; `free` says whether the spread could take it as a turn where the gesture
   * begins (it fits its view, or its pan stands at the page's end that way). The step to turn: −1, 1, or 0 for none.
   */
  take(pixels: number, at: number, free: (down: boolean) => boolean): -1 | 0 | 1 {
    if (at - this.last > GESTURE_GAP_MS) {
      this.moved = 0;
      this.spent = false;
      this.turns = free(pixels > 0);
    }
    this.last = at;
    if (this.spent || !this.turns) return 0;
    this.moved += pixels;
    if (Math.abs(this.moved) < TURN_PIXELS) return 0;
    this.spent = true;
    return this.moved > 0 ? 1 : -1;
  }
}
