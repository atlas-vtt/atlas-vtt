type Change<Stored> = (stored: Stored) => Stored;

/**
 * The edits memory holds and their files do not: one whose file could not be used, or whose write failed. They are
 * written before the record's next edit, or once its file can be read again, in the order they were made.
 */
export class OwedEdits<Stored> {
  private readonly edits = new Map<string, Change<Stored>[]>();
  /** Records whose failed write was tried again once: a disk that stays full is not asked every second. */
  private readonly retried = new Set<string>();

  has(id: string): boolean {
    return this.edits.has(id);
  }

  /** Every edit owed to the record and `next` after them, as one; they are no longer owed. */
  with(id: string, next: Change<Stored> = (stored) => stored): Change<Stored> {
    const owed = this.edits.get(id) ?? [];
    this.edits.delete(id);
    return owed.length === 0 ? next : (stored) => next(owed.reduce((record, change) => change(record), stored));
  }

  /** Answers whether a write that failed should be tried again by itself: once, until one succeeds. */
  owe(id: string, change: Change<Stored>): boolean {
    this.edits.set(id, [...(this.edits.get(id) ?? []), change]);
    const isFirst = !this.retried.has(id);
    this.retried.add(id);
    return isFirst;
  }

  written(id: string): void {
    this.retried.delete(id);
  }
}
