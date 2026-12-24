import { WorkerTaskError } from '../worker/protocol';

/** A number of turns at a piece of work, taken one after the other by whoever waits. */
export class Turns {
  private taken = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly atOnce: number) {}

  /** Waits for a turn; the function returned gives it back. A wait stopped by `signal` never takes one. */
  take(signal?: AbortSignal): Promise<() => void> {
    return new Promise((resolve, reject) => {
      const take = (): void => {
        if (signal?.aborted) {
          reject(new WorkerTaskError('aborted', 'The reading was stopped.'));
          this.next();
          return;
        }
        this.taken++;
        let given = false;
        resolve(() => {
          if (given) return;
          given = true;
          this.taken--;
          this.next();
        });
      };
      if (this.taken < this.atOnce) take();
      else this.waiting.push(take);
    });
  }

  /** Whoever waits now, taken off the wait: called, each finds its work stopped and takes no turn. */
  clear(): (() => void)[] {
    return this.waiting.splice(0);
  }

  private next(): void {
    if (this.taken < this.atOnce) this.waiting.shift()?.();
  }
}
