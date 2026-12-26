import { isNewerRelease } from '../changelog/version';

/** A part the watch looks up: Atlas, or a companion that signed in. */
export interface WatchedPart {
  readonly id: string;
  readonly repository: string;
  readonly installed: string;
}

/** A newer release of a part. */
export interface FoundUpdate {
  readonly id: string;
  readonly version: string;
}

export interface UpdateWatchDeps {
  /** The parts as they are now; one that signs in after a look is looked up at the next. */
  parts: () => readonly WatchedPart[];
  /** The release Obsidian would install now of a part, or null when it cannot be told (`readPublishedVersion`). */
  readPublished: (part: WatchedPart) => Promise<string | null>;
  /** The GM's switch, Settings → Updates. */
  enabled: () => boolean;
  online: () => boolean;
  /** Per part, the newest version the GM acted on in a notice; one at or above a release silences it. */
  announced: { get(id: string): string | null; raise(id: string, version: string): void };
  /** Shows one notice, in place of one still standing; `acted` is called once the GM uses it (Install, What's new, close). */
  announce: (found: readonly FoundUpdate[], acted: () => void) => void;
  now?: () => number;
}

/**
 * Knows which parts have a newer release out and says so until the GM acts on the notice: once per start of Atlas,
 * so a notice shown while nobody looked comes back the next time. It only looks: Obsidian's own updater installs, so
 * Atlas never downloads or replaces any files.
 */
export class UpdateWatch {
  private readonly found = new Map<string, string>();
  private running: Promise<void> | null = null;
  private disposed = false;
  private checkedAt: number | null = null;
  private readonly listeners = new Set<() => void>();
  /** Per part, the release this run of Atlas has shown a notice for: the hourly look never shows a second one. */
  private readonly shown = new Map<string, string>();

  constructor(private readonly deps: UpdateWatchDeps) {}

  /** By id, the release each part has published as far as the looks found; a failed look keeps what one before found. */
  published(): ReadonlyMap<string, string> {
    return this.found;
  }

  /** The parts with a release above the installed one, as the last looks found. */
  available(): FoundUpdate[] {
    return this.deps.parts().flatMap((part) => {
      const version = this.found.get(part.id);
      return version !== undefined && isNewerRelease(version, part.installed) ? [{ id: part.id, version }] : [];
    });
  }

  isChecking(): boolean {
    return this.running !== null;
  }

  /** When the last look ended, as `Date.now()` counts; null before the first. */
  lastChecked(): number | null {
    return this.checkedAt;
  }

  /** Hears every change of what the watch knows and of `isChecking()`; returns the unsubscribe. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Looks once; `force` (Check now) looks while switched off or offline too. One look at a time. */
  check(options: { force?: boolean } = {}): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.running) return this.running;
    if (!options.force && (!this.deps.enabled() || !this.deps.online())) return Promise.resolve();
    this.running = this.look().finally(() => {
      this.running = null;
      this.checkedAt = (this.deps.now ?? Date.now)();
      this.changed();
    });
    this.changed();
    return this.running;
  }

  /** Atlas unloaded: an answer still on its way announces nothing. */
  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
  }

  private async look(): Promise<void> {
    const parts = this.deps.parts();
    const answers = await Promise.all(parts.map(async (part) => [part, await this.deps.readPublished(part).catch(() => null)] as const));
    if (this.disposed) return;
    for (const [part, published] of answers) {
      // A failed look keeps what an earlier one found; the next one tries again.
      if (published !== null) this.found.set(part.id, published);
    }
    // Every update nobody acted on yet, so the notice that replaces a standing one says what that one said too.
    const open = this.available().filter(({ id, version }) => {
      const announced = this.deps.announced.get(id);
      return announced === null || isNewerRelease(version, announced);
    });
    let fresh = false;
    for (const { id, version } of open) {
      if (this.shown.get(id) !== version) fresh = true;
      this.shown.set(id, version);
    }
    if (!fresh) return;
    this.deps.announce(open, () => {
      for (const { id, version } of open) this.deps.announced.raise(id, version);
    });
  }

  private changed(): void {
    this.listeners.forEach(listener => listener());
  }
}
