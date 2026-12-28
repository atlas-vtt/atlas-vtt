import type { SceneStore } from './atlasView.ts';

export interface HeldInitiativePorts {
  setTimer(run: () => void, ms: number): number;
  /** Which combatants a write waits for changed. */
  changed(): void;
}

/**
 * Writes of the shared scene's tracker made while the GM works on another scene of the view. The view's store holds
 * that other scene then, so each waits, one for a combatant, until the shared scene is loaded again. What waits when
 * players are shown another scene is dropped: its asks stand in its own tracker, and are asked again with it.
 */
export class HeldInitiative {
  private readonly waiting = new Map<string, () => void>();
  private mapPath: string | null = null;
  private due = false;

  constructor(private readonly store: SceneStore, private readonly ports: HeldInitiativePorts) {}

  /** Whether a write for the combatant `entryId` waits. */
  has(entryId: string): boolean {
    return this.waiting.has(entryId);
  }

  /** Runs `write` for the combatant `entryId` once its scene is loaded: now, unless the GM works on another. */
  write(entryId: string, write: () => void): void {
    const { held, mapPath } = this.store.getState();
    if (held !== true) return write();
    this.mapPath = mapPath;
    this.waiting.set(entryId, write);
    this.ports.changed();
  }

  /** The scene changed: what waits is written once whoever tells of the change is done. */
  sceneChanged(): void {
    if (this.waiting.size === 0 || this.due || this.store.getState().held === true) return;
    this.due = true;
    this.ports.setTimer(() => {
      this.due = false;
      this.flush();
    }, 0);
  }

  private flush(): void {
    const { held, mapPath } = this.store.getState();
    if (held === true) return;
    const writes = [...this.waiting.values()];
    this.waiting.clear();
    if (mapPath === this.mapPath) for (const write of writes) write();
    this.ports.changed();
  }
}
