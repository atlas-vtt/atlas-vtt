import type { MeasurementSettings } from '../../../grid/measurementFormat';
import { AREA_SAMPLE_SPACING } from '../../../vision/areaReach';
import { DEFAULT_CONE_ANGLE } from '../../../grid/measurementFormat';
import { wallRadius, worldTexel } from '../../../lighting/lightingConstants';
import { unitScaleOf } from '../../../lighting/lightingUnits';
import { lightZoneList, withZones } from '../../../lighting/lightZones';
import { readSceneLighting } from '../../../lighting/sceneLightingOptions';
import { sealedWalls } from '../../../lighting/sealWalls';
import { measureList } from '../../../measure/keptMeasures';
import type { KeptMeasure } from '../../../measure/measureTypes';
import type { GridState } from '../../../types/gridTypes';
import type { LightSource, LightZone } from '../../../types/lightingTypes';
import type { WallSegment } from '../../../types/wallTypes';
import { isRecord } from '../../../utils/guards';
import { activeLights, engineLight } from '../../../vision/lightSources';
import { LightReaches } from '../../../vision/lightReaches';
import type { LightReach } from '../../../vision/sight';
import { wallList } from '../../../vision/wallList';
import { playersTokens } from './litWhole.ts';
import { onFloor, type VeiledScene } from './worldMapVeil.ts';

/** The most lights of one map the book lights it by: a map with more stays as dark as its ambient light has it. */
const MAX_LIGHTS = 200;
/** The world the walls' gaps are sealed for where the map's size is not read: as fine as the table seals a large map's. */
const UNKNOWN_MAP = { width: 8192, height: 8192 };

/** A light that shines on a map seen whole: what it reaches, as walls leave it, its colour (`#rrggbb`) and how strongly it burns. */
export interface GroundLight {
  readonly reach: LightReach;
  readonly colour: string;
  readonly intensity: number;
}

/**
 * The lights that shine on floor `floor` of a lit scene as players' lighting has them, each as far as
 * walls let it, by the table's own code: what is switched on (`activeLights`), in the scene's units
 * (`measurement`), traced as the table's rule traces it (`LightReaches`). None where there are more
 * than the book draws.
 */
export function groundLights(scene: VeiledScene, floor: string | null, measurement: Pick<MeasurementSettings, 'unitDistance'> | null): readonly GroundLight[] {
  const { state, levels } = scene;
  const objects = isRecord(state.objects) ? state.objects : {};
  const lights = onFloor(objects, 'lights', floor, levels) as Record<string, LightSource>;
  const grid = isRecord(state.grid) && typeof state.grid.size === 'number' ? (state.grid as Pick<GridState, 'size'>) : null;
  const scale = unitScaleOf(measurement, grid);
  const zones = lightZoneList(onFloor(objects, 'lightZones', floor, levels) as Record<string, LightZone>);
  const kept = { measures: measureList(onFloor(objects, 'measures', floor, levels) as Record<string, KeptMeasure>), scale, coneAngle: DEFAULT_CONE_ANGLE };
  const shining = activeLights(lights, playersTokens(objects, floor, scene), withZones(readSceneLighting(state.lighting), zones), kept);
  if (shining.length === 0 || shining.length > MAX_LIGHTS) return [];
  const drawn = shining.map((light) => engineLight(light, scale));
  const texel = worldTexel(UNKNOWN_MAP);
  const walls = sealedWalls(wallList(onFloor(objects, 'walls', floor, levels) as Record<string, WallSegment>), texel);
  const reaches = new LightReaches().sync(drawn, walls, { spacing: scale.cellSize * AREA_SAMPLE_SPACING, clearance: wallRadius(texel) });
  return shining.flatMap(({ emission }, index) => {
    const reach = reaches[index];
    return reach === undefined || reach.dim <= 0 || reach.darkness === true ? [] : [{ reach, colour: emission.color, intensity: emission.intensity }];
  });
}
