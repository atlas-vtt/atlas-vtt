/** How often in a row a file may fail to save before the books are written without it. */
export const SAVE_TRIES = 3;

interface Waiting {
  readonly save: () => Promise<void>;
  readonly failed: number;
}

/**
 * The notes, scenes and value files that are saved before the campaign's books: a write's receipt in the books must not
 * reach the disk ahead of what it wrote. One that cannot be saved (its scene was deleted, its editor fails) must not keep
 * everybody's books from the disk either: after `SAVE_TRIES` they go without it.
 */
export class FilesFirst {
  private readonly files = new Map<object | string, Waiting>();

  waits(): boolean {
    return this.files.size > 0;
  }

  add(file: object | string, save: () => Promise<void>): void {
    this.files.set(file, { save, failed: this.files.get(file)?.failed ?? 0 });
  }

  /** Saves all that wait, those added meanwhile too; false where one failed and is to be tried again. */
  async save(): Promise<boolean> {
    let isWhole = true;
    while (isWhole && this.files.size > 0) {
      const batch = [...this.files];
      const saves = await Promise.allSettled(batch.map(async ([, { save }]) => save()));
      saves.forEach((result, at) => {
        const [file, waiting] = batch[at]!;
        if (result.status === 'fulfilled') {
          if (this.files.get(file)?.save === waiting.save) this.files.delete(file);
        } else if (waiting.failed + 1 < SAVE_TRIES) {
          this.files.set(file, { save: this.files.get(file)?.save ?? waiting.save, failed: waiting.failed + 1 });
          isWhole = false;
        } else {
          console.error('[Atlas] The players\' books are saved without a change that could not be:', result.reason);
          this.files.delete(file);
        }
      });
    }
    return isWhole;
  }
}
