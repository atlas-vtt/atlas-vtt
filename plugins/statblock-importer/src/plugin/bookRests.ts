/** A book shown nowhere keeps its PDF open in its worker this long, so the book shown again soon opens at once. */
export const KEEP_OPEN_MS = 120_000;

/** How many books Atlas's DM screen keeps warm at once, beyond `KEEP_OPEN_MS`: one per page of the screen at most, as GMs use it. */
export const SCREEN_WARM = 2;

/**
 * When a book's PDF worker is let go (`BookSession.rest`): once no view shows the book, a panel nor Atlas's DM screen,
 * and `KEEP_OPEN_MS` has passed. The books last shown in the DM screen, `SCREEN_WARM` of them, stay open while the
 * importer runs: the screen comes and goes with every Tab, and its book must be on screen at once each time. A reading
 * or an import under way keeps its worker however this goes.
 */
export class BookRests {
  private readonly views = new Map<string, number>();
  private readonly shownListeners = new Set<(sha256: string) => void>();
  private readonly timers = new Map<string, number>();
  private warm: string[] = [];
  private stopped = false;

  constructor(private readonly rest: (sha256: string) => void, private readonly after = KEEP_OPEN_MS) {}

  /** A view shows the book until the function returned is called. */
  hold(sha256: string): () => void {
    const before = this.views.get(sha256) ?? 0;
    this.views.set(sha256, before + 1);
    if (before === 0) for (const listener of this.shownListeners) listener(sha256);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = (this.views.get(sha256) ?? 1) - 1;
      if (left > 0) this.views.set(sha256, left);
      else this.views.delete(sha256);
      this.later(sha256);
    };
  }

  /** Whether a view shows the book now. */
  shows(sha256: string): boolean {
    return this.views.has(sha256);
  }

  /** Hears each book a view starts to show where none showed it; the returned function stops hearing. */
  onShown(listener: (sha256: string) => void): () => void {
    this.shownListeners.add(listener);
    return () => this.shownListeners.delete(listener);
  }

  /** The book's PDF was opened for something no view shows (an add): it rests in time, as a book whose last view left does. */
  opened(sha256: string): void {
    this.later(sha256);
  }

  /** The book was shown in the DM screen: it stays warm, and the one shown there longest ago beyond `SCREEN_WARM` rests in time. */
  keepWarm(sha256: string): void {
    this.warm = [...this.warm.filter((each) => each !== sha256), sha256];
    const cooled = this.warm.slice(0, Math.max(0, this.warm.length - SCREEN_WARM));
    this.warm = this.warm.slice(cooled.length);
    for (const each of cooled) this.later(each);
  }

  /** The importer goes: no rest is waited for, nor started by a view that leaves later. */
  stop(): void {
    this.stopped = true;
    for (const timer of this.timers.values()) window.clearTimeout(timer);
    this.timers.clear();
  }

  private later(sha256: string): void {
    if (this.stopped || this.views.has(sha256) || this.warm.includes(sha256)) return;
    window.clearTimeout(this.timers.get(sha256));
    this.timers.set(sha256, window.setTimeout(() => {
      this.timers.delete(sha256);
      if (!this.views.has(sha256) && !this.warm.includes(sha256)) this.rest(sha256);
    }, this.after));
  }
}
