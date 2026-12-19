/**
 * The PDFs being added as books, listed from the moment each add is asked for until it ends, and added one after
 * another: Atlas's Books tab shows each as a card of its own meanwhile (`AtlasPendingBook`).
 */

/** A PDF being added, as Atlas's Books tab lists it. */
export interface PendingAdd {
  /** The add's own key, the same while it runs. */
  readonly key: string;
  /** The book's title, which its card shows until its cover is drawn. */
  readonly name: string;
  /** The Atlas collection it goes to; `null` for none known, which Atlas's card cannot stand in. */
  readonly collectionId: string | null;
  /** How far the add has come, 0 to 1; `null` while it waits its turn. */
  readonly progress: number | null;
  /** The book's hash, once its PDF was opened. */
  readonly bookId: string | null;
  /** Its cover's width over its height, once its PDF was opened; `null` before. */
  readonly aspect: number | null;
}

/** The book an add came to once its PDF was opened, and its cover's width over its height. */
export interface AddedBook {
  readonly id: string;
  readonly aspect: number | null;
}

/** What an add says as it goes: how far it has come, and which book it is once its PDF was opened. */
export interface AddSteps {
  step(progress: number, book?: AddedBook): void;
}

export class BookAdds {
  private adds: readonly PendingAdd[] = [];
  private tail: Promise<void> = Promise.resolve();
  private made = 0;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The adds asked for and not ended, in the order they run: the first is under way, the others wait. */
  readonly getSnapshot = (): readonly PendingAdd[] => this.adds;

  /**
   * Lists an add at once and runs it once every add asked for before it has ended. Resolves with what it answered once
   * it ended, and with `null` where it failed, which it logs: the adds after it run all the same.
   */
  add<T>(name: string, collectionId: string | null, run: (steps: AddSteps) => Promise<T>): Promise<T | null> {
    this.made += 1;
    const key = `add-${this.made}`;
    this.adds = [...this.adds, { key, name, collectionId, progress: null, bookId: null, aspect: null }];
    this.tell();
    const steps: AddSteps = { step: (progress, book) => this.update(key, progress, book) };
    const ran = this.tail.then(async () => {
      this.update(key, 0);
      try {
        return await run(steps);
      } catch (error: unknown) {
        console.error('[Atlas Statblock Importer] The PDF could not be added', error);
        return null;
      } finally {
        this.adds = this.adds.filter((each) => each.key !== key);
        this.tell();
      }
    });
    this.tail = ran.then(() => undefined);
    return ran;
  }

  private update(key: string, progress: number, book?: AddedBook): void {
    this.adds = this.adds.map((each) => (each.key === key ? { ...each, progress, bookId: book?.id ?? each.bookId, aspect: book?.aspect ?? each.aspect } : each));
    this.tell();
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }
}
