import type { SceneState, SceneStore } from './atlasView.ts';

export interface HeldInitiativePorts {
  setTimer(run: () => void, ms: number): number;
  /** The asks of a scene whose dice are in the air. */
  thrown(state: SceneState): readonly string[];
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
  /** The asks whose dice were in the air as the GM left the scene: its file keeps none of them. */
  private readonly inTheAir = new Set<string>();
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

  /** Whether the dice thrown for `ask` were in the air as the GM left the scene, whose tracker forgot the ask with that; told once. */
  leftInTheAir(ask: string): boolean {
    return this.inTheAir.delete(ask);
  }

  /** The scene reads as `state` now, held from the change on that tells so: what waits is written once whoever tells of the change is done. */
  sceneChanged(state: SceneState): void {
    if (state.held === true) {
      for (const ask of this.ports.thrown(state)) this.inTheAir.add(ask);
      return;
    }
    if (this.waiting.size === 0 || this.due) return;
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
