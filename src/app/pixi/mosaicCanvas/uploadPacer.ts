/** How many texture uploads fit into a frame, by what an upload has cost on this device so far. Pure: no PIXI, no DOM. */

/**
 * Milliseconds of a frame tessera uploads may take. A 512 px tessera took 1.3 to 2 ms of `texImage2D` on a
 * desktop GPU, so four a frame cost 5 to 8 ms of the 16.7 a frame has while a pan streams tesserae in.
 */
export const TESSERA_UPLOAD_MS_PER_FRAME = 2;

/** Weight of the newest upload in the running estimate: one slow upload (a GPU restore) fades within a few frames. */
const ESTIMATE_WEIGHT = 0.25;

export class UploadPacer {
  /** What one upload costs, in milliseconds; null before the first was measured. */
  private estimate: number | null = null;

  constructor(
    private readonly budgetMs = TESSERA_UPLOAD_MS_PER_FRAME,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** The cost of one upload as measured so far, in milliseconds; null before any. */
  get costMs(): number | null {
    return this.estimate;
  }

  /**
   * Runs `upload` on `items` in their order for as long as the next one is expected to end within the frame's
   * budget, and at least once, so uploads always move on; returns the items it ran. Each upload's time is
   * measured into the estimate.
   */
  run<T>(items: Iterable<T>, upload: (item: T) => void): T[] {
    const done: T[] = [];
    const start = this.now();
    for (const item of items) {
      if (done.length > 0 && this.now() - start + (this.estimate ?? 0) > this.budgetMs) break;
      const before = this.now();
      upload(item);
      done.push(item);
      this.measure(this.now() - before);
    }
    return done;
  }

  private measure(ms: number): void {
    this.estimate = this.estimate === null ? ms : this.estimate + (ms - this.estimate) * ESTIMATE_WEIGHT;
  }
}
