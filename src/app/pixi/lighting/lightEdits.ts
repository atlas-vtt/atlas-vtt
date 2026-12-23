import { emissionChange, withEmissionChange, type EmissionFields } from '../../lighting/lightEmissionChange';
import { readLight } from '../../lighting/lightingObjects';
import { lightEditTargets } from '../../lighting/lightSelection';
import { levelObjects } from '../../levels/levelObjects';
import type { ViewAtlasStore } from '../../storeFactory';
import { runHistoryTransaction } from '../../stores/history';
import type { LightChanges, LightEmission, LightSource } from '../../types/lightingTypes';

/**
 * The edits the light popover of `lightId` makes: to that light alone, or, where it is one of
 * several selected lights, to all of them (`lightEditTargets`). Each edit is one undo step, and
 * writes to the other lights only the fields its control set, so each keeps its own values
 * otherwise; a preset makes them all that light.
 */
export interface LightEdits {
  /** The light's emission became `next` by an edit of `fields`: the others take those fields. */
  emission: (next: LightEmission, fields: EmissionFields) => void;
  /** Sets the same fields on every light; a light glowing from an area takes no direction. */
  set: (changes: Pick<LightChanges, 'hidden' | 'activeBelowAmbient' | 'rotation'>) => void;
  remove: () => void;
}

export function lightEdits(store: ViewAtlasStore, lightId: string): LightEdits {
  const each = (changes: (light: LightSource) => LightChanges | null): void => {
    runHistoryTransaction(store, () => {
      const state = store.getState();
      const { lights } = levelObjects(state);
      for (const id of lightEditTargets(state, lightId)) {
        const light = readLight(lights[id]);
        const change = light && changes(light);
        if (change) state.patchObject('lights', id, change);
      }
    });
  };
  return {
    emission: (next, fields) => {
      each((light) => ({
        emission: light.id === lightId ? next : withEmissionChange(light.emission, emissionChange(light.emission, next, fields), !!light.area),
      }));
    },
    set: (changes) => {
      each((light) => (light.area && 'rotation' in changes ? null : changes));
    },
    remove: () => store.getState().removeObjects(lightEditTargets(store.getState(), lightId)),
  };
}
