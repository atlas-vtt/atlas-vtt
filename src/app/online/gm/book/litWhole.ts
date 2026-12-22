import { DEFAULT_CONE_ANGLE } from '../../../grid/measurementFormat';
import { unitScaleOf } from '../../../lighting/lightingUnits';
import { lightZoneList, withZones } from '../../../lighting/lightZones';
import { readSceneLighting } from '../../../lighting/sceneLightingOptions';
import { splitBlocking } from '../../../lighting/segments';
import { measureList } from '../../../measure/keptMeasures';
import type { KeptMeasure } from '../../../measure/measureTypes';
import { hiddenFromPlayers } from '../../../perception/framePerception';
import { mapTokens } from '../../../tokens/offMap';
import type { TokenEntity } from '../../../types';
import type { GridState } from '../../../types/gridTypes';
import type { LightSource, LightZone } from '../../../types/lightingTypes';
import type { WallSegment } from '../../../types/wallTypes';
import { isRecord } from '../../../utils/guards';
import { activeLights, engineLight } from '../../../vision/lightSources';
import { wallList } from '../../../vision/wallList';
import { onFloor, type VeiledScene } from './worldMapVeil.ts';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The tokens of floor `floor` whose light players' lighting has: those on the map that players are not hidden from (`sharedSight`). */
export function playersTokens(objects: Readonly<Record<string, unknown>>, floor: string | null, scene: VeiledScene): Record<string, TokenEntity> {
  const tokens = Object.fromEntries(Object.entries(onFloor(objects, 'tokens', floor, scene.levels)).filter(([, token]) => isRecord(token))) as Record<string, TokenEntity>;
  return Object.fromEntries(Object.entries(mapTokens({ tokens })).filter(([, token]) => !hiddenFromPlayers(token) && finite(token.x) && finite(token.y)));
}

/**
 * Whether players' lighting of floor `floor` has a magical darkness that covers anything: a light
 * that shines by the table's rule (`activeLights`: a placed one switched on and awake under the
 * ambient light where it stands, one a token players' lighting has carries, one a kept area gives)
 * and is a darkness with a reach (`engineLight`).
 */
function darknessShines(scene: VeiledScene, floor: string | null): boolean {
  const { state, levels } = scene;
  const objects = isRecord(state.objects) ? state.objects : {};
  const zones = lightZoneList(onFloor(objects, 'lightZones', floor, levels) as Record<string, LightZone>);
  const grid = isRecord(state.grid) && typeof state.grid.size === 'number' ? (state.grid as Pick<GridState, 'size'>) : null;
  const scale = unitScaleOf(null, grid);
  const kept = { measures: measureList(onFloor(objects, 'measures', floor, levels) as Record<string, KeptMeasure>), scale, coneAngle: DEFAULT_CONE_ANGLE };
  const lights = activeLights(onFloor(objects, 'lights', floor, levels) as Record<string, LightSource>, playersTokens(objects, floor, scene), withZones(readSceneLighting(state.lighting), zones), kept);
  return lights.some((light) => {
    const drawn = engineLight(light, scale);
    return drawn.darkness === true && drawn.dim > 0;
  });
}

/** Whether floor `floor` has light zones and walls that stop light (`splitBlocking`), at which the table ends a zone's soft edge and which it darkens where a darker zone meets them. */
function zonesMeetWalls({ state, levels }: VeiledScene, floor: string | null): boolean {
  const objects = isRecord(state.objects) ? state.objects : {};
  if (lightZoneList(onFloor(objects, 'lightZones', floor, levels) as Record<string, LightZone>).length === 0) return false;
  const { twoWay, oneWay, limited } = splitBlocking(wallList(onFloor(objects, 'walls', floor, levels) as Record<string, WallSegment>), 'light');
  return twoWay.length + oneWay.length + limited.length > 0;
}

/**
 * Whether the book draws floor `floor` of a lit scene that players see all of (no token there sees)
 * as the table draws it, by the table's own code: its ambient light, its light zones (the page
 * draws them with Atlas's `ZoneMap`) and the lights that shine there (`groundLights`). Where the table needs what the book does not carry, players are
 * shown the floor dark instead, never brighter than the table: under a magical darkness (the table
 * draws it as far as walls let it), and where its zones share it with walls that stop light.
 */
export function bookDrawsLight(scene: VeiledScene, floor: string | null): boolean {
  return !darknessShines(scene, floor) && !zonesMeetWalls(scene, floor);
}
