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
  /** Shows one notice for a look; `acted` is called once the GM uses it (Install, What's new, close). */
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

  private async look(): Promise<void> {
    const parts = this.deps.parts();
    const answers = await Promise.all(parts.map(async (part) => [part, await this.deps.readPublished(part).catch(() => null)] as const));
    const fresh: FoundUpdate[] = [];
    for (const [part, published] of answers) {
      // A failed look keeps what an earlier one found; the next one tries again.
      if (published === null) continue;
      this.found.set(part.id, published);
      const announced = this.deps.announced.get(part.id);
      if (isNewerRelease(published, part.installed) && this.shown.get(part.id) !== published
        && (announced === null || isNewerRelease(published, announced))) fresh.push({ id: part.id, version: published });
    }
    if (fresh.length === 0) return;
    for (const update of fresh) this.shown.set(update.id, update.version);
    this.deps.announce(fresh, () => {
      for (const update of fresh) this.deps.announced.raise(update.id, update.version);
    });
  }

  private changed(): void {
    this.listeners.forEach(listener => listener());
  }
}
