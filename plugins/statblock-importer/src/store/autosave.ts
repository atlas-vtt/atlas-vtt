/** Where an autosave writes: one file per book, by the PDF's hash. */
export interface AutosaveTarget<T> {
  write(value: T): Promise<void>;
  remove(sha256: string): Promise<void>;
}

/** How long a file waits after the last change before it is written. */
export const AUTOSAVE_MS = 600;

/**
 * Writes a book's file a moment after its last change, one write after the other, so typing does not write on every
 * key and two writes never cross. A value that could not be written waits for the next write, unless a newer one does.
 * Once it removed its file it writes no more.
 */
export class Autosave<T> {
  private timer: number | null = null;
  private pending: T | null = null;
  private lastWritten: T | null = null;
  private chain: Promise<void> = Promise.resolve();
  private draining: Promise<void> | null = null;
  private removed = false;

  /** `kind` names the file in what is logged. */
  constructor(private readonly files: AutosaveTarget<T>, private readonly kind: string, private readonly delayMs = AUTOSAVE_MS) {}

  schedule(value: T): void {
    if (this.removed) return;
    this.pending = value;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.delayMs);
  }

  /** Writes the waiting value now, coalescing flushes queued while an earlier write runs; resolves once every write asked for is done. */
  flush(): Promise<void> {
    this.cancel();
    if (this.pending === null) return this.chain;
    if (this.draining) return this.draining;
    const run = this.chain.then(async () => {
      if (this.draining === run) this.draining = null;
      this.cancel();
      const value = this.pending;
      this.pending = null;
      if (value === null || this.removed || value === this.lastWritten) return;
      try {
        await this.files.write(value);
        this.lastWritten = value;
      } catch (error: unknown) {
        console.error(`[Atlas Books] The ${this.kind} could not be written`, error);
        if (!this.removed) this.pending ??= value;
      }
    });
    this.draining = run;
    this.chain = run;
    return run;
  }

  /** Forgets a waiting value and removes the file, after any write under way. */
  remove(sha256: string): Promise<void> {
    this.removed = true;
    this.cancel();
    this.pending = null;
    this.lastWritten = null;
    this.draining = null;
    this.chain = this.chain.then(() => this.files.remove(sha256)).catch((error: unknown) => console.error(`[Atlas Books] The ${this.kind} could not be removed`, error));
    return this.chain;
  }

  private cancel(): void {
    if (this.timer !== null && typeof window !== 'undefined') window.clearTimeout(this.timer);
    this.timer = null;
  }
}
