import type { SceneState, SceneStore } from '../atlasView.ts';
import type { LightingSource } from '../atlasLighting.ts';
import { FloorSight } from '../floorSight.ts';
import { FloorStore } from '../floorStore.ts';
import type { FloorBelow } from './BelowView.ts';

/** A floor below as it is read: its state (the scene with that floor shown) and its light, worked out on the CPU. */
export interface BelowModel {
  state(): SceneState;
  readonly sight: FloorSight;
}

/** The floors below one floor, each lit once however many players look down at it. */
export class BelowModels {
  private readonly models = new Map<string, BelowModel & { below: FloorBelow }>();

  constructor(private readonly store: SceneStore, private readonly ports: { lightingSource(): LightingSource | null; cell(): number }) {}

  of(below: FloorBelow): BelowModel {
    let model = this.models.get(below.level);
    if (model === undefined) {
      const store = new FloorStore(this.store, below.level);
      const made: BelowModel & { below: FloorBelow } = {
        below, state: () => store.getState(),
        sight: new FloorSight({ state: () => store.getState(), map: () => made.below.size, lightingSource: () => this.ports.lightingSource(), cell: () => this.ports.cell() }),
      };
      this.models.set(below.level, (model = made));
    }
    model.below = below;
    return model;
  }
}
