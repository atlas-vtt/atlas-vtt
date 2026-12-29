import type { PacerClock } from '../../marks/index.ts';

/**
 * How long something is told in its last look and art while the next ones are read. A read ends within moments, also
 * where it fails; one that never ends (the store does not answer) must not leave an old look for good.
 */
export const LONGEST_READ_MS = 10_000;

/** One of a list as it is told now, as far as its pictures are read. */
export interface Telling<T> {
  /** What tells it apart from the list's others and stays its own. */
  readonly key: string;
  /** Whose it is; undefined for the GM's. */
  readonly owner: string | undefined;
  /** Whether every picture it shows is read, or could not be. */
  readonly read: boolean;
  readonly told: T;
}

/** What something was last told with once all of it was read, and since when its next is being read. */
interface Kept<T> {
  readonly told: T;
  readonly owner: string | undefined;
  readonly readingSince: number | null;
}

/**
 * Tells each of a list in its last look and art while the next ones are read, all of them together, so one told without
 * a look or art has none (`SharedLooks.keeps`, `SharedInitiative.keeps`). That is kept only of what the last list held
 * and is still its owner's: what is hidden, deleted or given to another player is told as far as it is read.
 */
export class LastTold<T> {
  private kept: ReadonlyMap<string, Kept<T>> = new Map();
  private recheck: number | undefined;

  /** `again` works the list out anew; `dressed` answers the first in the look and art of the second. */
  constructor(private readonly clock: PacerClock, private readonly again: () => void, private readonly dressed: (now: T, last: T) => T) {}

  /** What is told of all of a list, in its order; an empty one forgets everything. */
  keep(list: readonly Telling<T>[]): T[] {
    const now = this.clock.now();
    const kept = new Map<string, Kept<T>>();
    let until = Number.POSITIVE_INFINITY;
    const tellings = list.map(({ key, owner, read, told }) => {
      if (read) {
        kept.set(key, { told, owner, readingSince: null });
        return told;
      }
      const last = this.kept.get(key);
      const readingSince = last?.readingSince ?? now;
      if (last === undefined || last.owner !== owner || now - readingSince >= LONGEST_READ_MS) return told;
      kept.set(key, { ...last, readingSince });
      until = Math.min(until, readingSince + LONGEST_READ_MS);
      return this.dressed(told, last.told);
    });
    this.kept = kept;
    if (this.recheck !== undefined) this.clock.clearTimer(this.recheck);
    this.recheck = until === Number.POSITIVE_INFINITY ? undefined : this.clock.setTimer(() => {
      this.recheck = undefined;
      this.again();
    }, until - now);
    return tellings;
  }
}
