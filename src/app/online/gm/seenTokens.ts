/** The share of the GM's time that looking whether players see other tokens now may take between two lists. */
const LOOK_SHARE = 0.1;

/**
 * The tokens players saw as their last list was read, and whether they see others now. Looking costs what working
 * the players' sight out costs: next to nothing where the GM's canvas shows the floor, more where it is worked out on
 * the CPU, and then it is asked less often (`LOOK_SHARE`).
 */
export class SeenTokens {
  private seen: ReadonlySet<string> = new Set();
  /** Until when nothing is looked at: looking took so long last time. */
  private lookAgainAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly now: () => number) {}

  /** Notes the GM ids of the tokens a list is read with, and whether they differ from the last list. */
  listed(tokenIds: Iterable<string>): boolean {
    const next = new Set(tokenIds);
    const diff = next.size !== this.seen.size || [...next].some((id) => !this.seen.has(id));
    this.seen = next;
    return diff;
  }

  reset(): void {
    this.seen = new Set();
    this.lookAgainAt = Number.NEGATIVE_INFINITY;
  }

  /** Whether players see a token the last list did not hold, or no longer one it did; `read` tells those they see now, null while it cannot. */
  changed(read: () => ReadonlySet<string> | null): boolean {
    const from = this.now();
    if (from < this.lookAgainAt) return false;
    const seen = read();
    const to = this.now();
    this.lookAgainAt = to + (to - from) / LOOK_SHARE;
    return seen !== null && (seen.size !== this.seen.size || [...seen].some((id) => !this.seen.has(id)));
  }
}
