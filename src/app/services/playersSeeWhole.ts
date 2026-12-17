import { readSceneLighting } from '../lighting/sceneLightingOptions';
import { levelForeground } from '../levels/levelEdits';
import { onLevel, type SceneLevels } from '../levels/sceneLevels';
import { isRecord } from '../utils/guards';

/**
 * Whether players see all of floor `floor` of a scene as its file saved it (`state`; null `floor`:
 * a scene of one level): dynamic lighting off, which token vision and explored memory act under too,
 * no roof over that floor, and no fog painted on it. Fog painted and erased again still counts, since
 * telling what it left covered means replaying every stroke; only cleared fog leaves the floor open.
 */
export function playersSeeWhole(state: Readonly<Record<string, unknown>>, levels: SceneLevels, floor: string | null): boolean {
  if (readSceneLighting(state.lighting).enabled || levelForeground({ levels }, floor) !== null) return false;
  const objects = isRecord(state.objects) ? state.objects : {};
  const fog = isRecord(objects.fog) ? Object.values(objects.fog) : [];
  return !fog.some((operation) => isRecord(operation) && operation.isErasing !== true
    && (floor === null || onLevel(operation, floor, levels)));
}
