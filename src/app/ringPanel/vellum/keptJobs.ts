/**
 * Work kept by key: done once while anyone wants it, its result kept for the next who asks (the latest asked kept
 * longest, at most `limit`). A job nobody wants any more is stopped before it is done, and what it makes anyway is let
 * go (`forget`); one that failed is remembered as failed, so nobody waits for it.
 */
interface Running<T> {
  readonly promise: Promise<T>;
  readonly controller: AbortController;
  /** How many who asked with a signal still want it. */
  wanted: number;
  /** Someone asked without a signal: it runs to its end. */
  held: boolean;
}

export class KeptJobs<T> {
  private readonly done = new Map<string, T>();
  private readonly failed = new Set<string>();
  private readonly running = new Map<string, Running<T>>();

  constructor(private readonly limit: number, private readonly forget: (value: T) => void) {}

  /** The result of `key` where it is done; null where it failed; undefined while it is not done or never asked. */
  state(key: string): T | null | undefined {
    if (this.done.has(key)) return this.done.get(key);
    return this.failed.has(key) ? null : undefined;
  }

  /** The result of `key`, started by `start` where nobody asked yet. Without `wanted`, the job runs to its end. */
  run(key: string, start: (signal: AbortSignal) => Promise<T>, wanted?: AbortSignal): Promise<T> {
    if (this.done.has(key)) {
      const value = this.done.get(key) as T;
      // Most recently asked last, so the oldest goes first.
      this.done.delete(key);
      this.done.set(key, value);
      return Promise.resolve(value);
    }
    const job = this.running.get(key) ?? this.start(key, start);
    if (!wanted) job.held = true;
    else if (wanted.aborted) this.unwant(key, job, 0);
    else {
      job.wanted++;
      wanted.addEventListener('abort', () => this.unwant(key, job, 1), { once: true });
    }
    return job.promise;
  }

  /** Stops every job and lets go of everything kept: Atlas unloads. */
  clear(): void {
    for (const job of this.running.values()) job.controller.abort();
    this.running.clear();
    for (const value of this.done.values()) this.forget(value);
    this.done.clear();
    this.failed.clear();
  }

  private start(key: string, start: (signal: AbortSignal) => Promise<T>): Running<T> {
    const controller = new AbortController();
    this.failed.delete(key);
    const job: Running<T> = {
      controller, wanted: 0, held: false,
      promise: start(controller.signal).then((value) => {
        if (this.running.get(key) !== job) {
          this.forget(value);
          return value;
        }
        this.running.delete(key);
        this.keep(key, value);
        return value;
      }, (error: unknown) => {
        if (this.running.get(key) === job) {
          this.running.delete(key);
          this.failed.add(key);
          while (this.failed.size > this.limit) this.failed.delete(this.failed.values().next().value!);
        }
        throw error;
      }),
    };
    // Those who stopped wanting it hear nothing of its end.
    job.promise.catch(() => undefined);
    this.running.set(key, job);
    return job;
  }

  private unwant(key: string, job: Running<T>, by: number): void {
    job.wanted -= by;
    if (job.wanted > 0 || job.held || this.running.get(key) !== job) return;
    this.running.delete(key);
    job.controller.abort();
  }

  private keep(key: string, value: T): void {
    this.done.set(key, value);
    while (this.done.size > this.limit) {
      const [oldest, old] = this.done.entries().next().value!;
      this.done.delete(oldest);
      this.forget(old);
    }
  }
}
