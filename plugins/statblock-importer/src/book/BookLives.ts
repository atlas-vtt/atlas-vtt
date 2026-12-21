import { KeyedQueue } from '../store/keyedQueue';

/**
 * Everything that changes what exists of a book runs in the book's own queue, one operation after the other: locating
 * its PDF, opening it, keeping its records, adding its session, forgetting it and removing its files. An operation is
 * asked for with a ticket, taken when the user asked; a forget asked for after that ticket drops every part of the
 * operation that has not started yet, where it stands in the queue, and runs after the part that runs. Once the lives
 * end (the importer unloads) nothing waiting starts, and what runs stops at its next await.
 */

/** When the user asked for an operation: a forget asked for later drops what of it has not started. */
export type Ticket = number;

/** The lives ended while an operation awaited: it stops there. */
export class LivesEnded extends Error {
  constructor() {
    super('The importer is unloading.');
  }
}

/**
 * Awaits `promise` within an operation of a book. Where the lives ended meanwhile, `release` lets go of what it
 * answered (a PDF opened, say) and the operation stops with `LivesEnded`.
 */
export type Hold = <T>(promise: Promise<T>, release?: (value: T) => void) => Promise<T>;

export class BookLives {
  private readonly queue = new KeyedQueue();
  private tickets = 0;
  /** The ticket of the last forget asked for, by book. */
  private readonly forgotten = new Map<string, Ticket>();
  /** How many forgets of each book are asked for and not done. */
  private readonly forgetting = new Map<string, number>();
  /** The last forget asked for of each book, which forgets it in place of those before it. */
  private readonly lastForgets = new Map<string, Promise<void>>();
  private ended = false;

  ticket(): Ticket {
    return ++this.tickets;
  }

  /**
   * Runs `work` for the book once every operation of it asked for before has ended; `dropped` answers in its place where
   * a forget of the book was asked for after `ticket`, or the lives ended, before its turn came, or where it stopped
   * because they ended.
   */
  run<T>(sha256: string, ticket: Ticket, work: (hold: Hold) => Promise<T>, dropped: () => T): Promise<T> {
    if (this.ended) return Promise.resolve(dropped());
    return this.queue.run(sha256, () => (this.ended || this.forgottenSince(sha256, ticket) ? Promise.resolve(dropped()) : work(this.hold)))
      .catch((error: unknown) => {
        if (error instanceof LivesEnded) return dropped();
        throw error;
      });
  }

  /**
   * Forgets the book: after the operation of it that runs, in place of those that wait, never once the lives ended. A
   * forget asked for after this one forgets the book in its place, and this one answers once that one is done.
   */
  forget(sha256: string, work: (hold: Hold) => Promise<void>): Promise<void> {
    const ticket = this.ticket();
    this.forgotten.set(sha256, ticket);
    this.forgetting.set(sha256, (this.forgetting.get(sha256) ?? 0) + 1);
    // Done within its turn, so the operation after it already finds the book forgotten.
    const done = (): void => {
      const left = (this.forgetting.get(sha256) ?? 1) - 1;
      if (left > 0) this.forgetting.set(sha256, left);
      else this.forgetting.delete(sha256);
    };
    let dropped = false;
    const forgetting: Promise<void> = this.run(sha256, ticket, async (hold) => {
      try {
        await work(hold);
      } finally {
        done();
      }
    }, () => {
      done();
      dropped = true;
    })
      .then(() => (dropped && !this.ended ? this.lastForgets.get(sha256) : undefined))
      .finally(() => {
        if (this.lastForgets.get(sha256) === forgetting) this.lastForgets.delete(sha256);
      });
    this.lastForgets.set(sha256, forgetting);
    return forgetting;
  }

  /** A forget of the book was asked for after `ticket`: what the operation of that ticket would show next is no more. */
  forgottenSince(sha256: string, ticket: Ticket): boolean {
    return (this.forgotten.get(sha256) ?? 0) > ticket;
  }

  /** A forget of the book is asked for and not done: the book has left the library. */
  isForgetting(sha256: string): boolean {
    return this.forgetting.has(sha256);
  }

  /** The importer unloads: nothing waiting starts, and what runs stops at its next await. */
  end(): void {
    this.ended = true;
  }

  private readonly hold: Hold = async <T>(promise: Promise<T>, release?: (value: T) => void): Promise<T> => {
    const value = await promise;
    if (!this.ended) return value;
    release?.(value);
    throw new LivesEnded();
  };
}
