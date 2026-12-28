/** Lets tasks run side by side while the bytes they hold together stay within `limit`; one larger than that runs alone. */
export class ByteGate {
  private held = 0;
  private readonly waiting: { bytes: number; enter: () => void }[] = [];

  constructor(private readonly limit: number) {}

  /** Runs `task`, which holds `bytes` in memory, in its turn. */
  async hold<T>(bytes: number, task: () => Promise<T>): Promise<T> {
    await new Promise<void>((enter) => {
      this.waiting.push({ bytes, enter });
      this.admit();
    });
    try {
      return await task();
    } finally {
      this.held -= bytes;
      this.admit();
    }
  }

  /** In the order they came, so a large one is not passed by small ones for good. */
  private admit(): void {
    for (let next = this.waiting[0]; next && (this.held === 0 || this.held + next.bytes <= this.limit); next = this.waiting[0]) {
      this.waiting.shift();
      this.held += next.bytes;
      next.enter();
    }
  }
}
