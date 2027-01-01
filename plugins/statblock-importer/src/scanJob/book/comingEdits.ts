/**
 * What the user did that is still on its way into the draft: a creature clicked is looked for, or its name read. An
 * Import pressed meanwhile waits for it, so nothing the user sees taken is left out of it.
 */
export class ComingEdits {
  private readonly coming = new Set<Promise<unknown>>();

  /** The draft changes once `answer` has settled. */
  add(answer: Promise<unknown>): void {
    const settled = answer.catch(() => undefined).finally(() => this.coming.delete(settled));
    this.coming.add(settled);
  }

  get any(): boolean {
    return this.coming.size > 0;
  }

  /** Resolves once nothing is on its way any more, or `signal` stops the wait. */
  async all(signal: AbortSignal): Promise<void> {
    const stopped = new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
    // What has come may bring more: a creature found has its name read.
    while (this.any && !signal.aborted) await Promise.race([Promise.all(this.coming), stopped]);
  }
}
