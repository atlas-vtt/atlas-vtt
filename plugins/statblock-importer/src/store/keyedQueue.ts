/**
 * Work done one after the other for each key: a book's draft or cover is written and removed by one
 * piece of work at a time, so two writers never share its temporary file. Work for other keys runs
 * alongside.
 */
export class KeyedQueue {
  private readonly tails = new Map<string, Promise<void>>();

  /** Starts `work` once every piece of work asked for before under `key` has ended, however it ended. */
  run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const done = (this.tails.get(key) ?? Promise.resolve()).then(work);
    const tail = done.then(() => undefined, () => undefined);
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return done;
  }
}
