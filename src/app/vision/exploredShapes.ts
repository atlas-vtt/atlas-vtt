import { perceivedLevel, showsMap } from '../gameSystems/senseRules';
import type { SceneLighting } from '../types/lightingTypes';
import { exploredMemoryOn } from '../lighting/sceneLightingOptions';
import { ambientLevel } from './lightLevels';
import { recordedPolygons, type AmbientLight, type LightReach, type Sight, type SightRegion } from './sight';
import type { Point } from '../types/visionTypes';
import type { Polygon } from './visibility';
import type { TexelMask } from '../levels/stackClip';

/**
 * What explored memory records: `polygons`, drawn only inside `clip` when it is set, and without
 * the `areas` of `except` (magical darkness), which are recorded only inside `unless` (what a
 * sense that sees in magical darkness perceives).
 */
export interface ExploredShapes {
  polygons: Polygon[];
  clip: Polygon[] | null;
  except?: { areas: Polygon[]; unless: Polygon[] };
  /**
   * A scene with ambient zones: where the ambient light is lit, painted before `polygons` and
   * inside `clip` like them. `base` is the scene itself, then each zone in its order: a lit one
   * adds its polygon, a dark one takes it away.
   */
  ambient?: { base: boolean; zones: { polygon: Polygon; lit: boolean }[] };
  /**
   * The memory's texels that may record anything of these shapes (`stampClip`): what is seen of a
   * level below through openings above is recorded only where the openings showed it.
   */
  within?: TexelMask;
  /**
   * The point each polygon that is star-shaped around one is seen from (sight from its token, a
   * light's reach from its flame): such a polygon is drawn as a fan from it, where cutting it into
   * triangles took milliseconds a stamp for the thousands of corners a cave's walls give it.
   */
  fans?: ReadonlyMap<Polygon, Point>;
}

/** A region whose sense shows the map, with the area it covers. */
type MapRegion = SightRegion & { polygon: Polygon };

function isMapRegion(region: SightRegion): region is MapRegion {
  return showsMap(region.sense) && region.polygon !== null;
}

function seesByLight({ sense }: SightRegion): boolean {
  return perceivedLevel(sense, 'bright') !== null || perceivedLevel(sense, 'dim') !== null;
}

/**
 * Whether the token sees the whole region in a dark scene: the sense sees in darkness, and what
 * is lit there is seen too, by the sense itself or, for a sense of the eyes, by the token's
 * sight, which reaches at least as far.
 */
function seesInDarkness(region: SightRegion): boolean {
  return perceivedLevel(region.sense, 'dark') !== null && (seesByLight(region) || !region.sense.worksWhileBlinded);
}

/**
 * The part of the map the vision tokens actually saw, through senses that show the map (never
 * through one that only senses creatures): in ambient light, every region whose sense sees at
 * that level; in a dark scene, where light reaches inside a region that sees by light, and the
 * regions of senses that see in darkness. Null when nothing is recorded: when the scene
 * remembers nothing, and when no token has vision (then line of sight hides nothing and there
 * is nothing to remember).
 */
export function exploredShapes(
  sight: Sight,
  scene: AmbientLight & Pick<SceneLighting, 'exploredMemory'>,
  lights: readonly LightReach[],
): ExploredShapes | null {
  if (!exploredMemoryOn(scene) || sight.all) return null;
  const regions = sight.regions.filter(isMapRegion);
  const extras = { ...magicalDarkness(regions, lights), fans: fansOf(regions, lights) };
  const level = ambientLevel(scene);
  if (scene.zones?.length) return withZones(regions, scene, lights, extras);
  if (level !== 'dark') {
    const seen = regions.filter(({ sense }) => perceivedLevel(sense, level) !== null).map((region) => region.polygon);
    return seen.length > 0 ? { polygons: seen, clip: null, ...extras } : null;
  }
  const byLight = regions.filter(seesByLight).map((region) => region.polygon);
  const inDarkness = regions.filter(seesInDarkness).map((region) => region.polygon);
  const shining = byLight.length > 0 ? lights.filter((light) => !light.darkness) : [];
  if (shining.length === 0 && inDarkness.length === 0) return null;
  // The light polygons count only inside a region that sees by light; a region that sees in darkness is seen whole.
  const shapes = withPolygons({ clip: [...new Set([...byLight, ...inDarkness])], ...extras }, () => [...recordedPolygons(shining, extras.fans), ...inDarkness]);
  if (shining.length > 1 && !extras.except) clippedLights.set(shapes, { shining, inDarkness });
  return shapes;
}

/** Only a plain, clipped stamp can discard distant lights before resolving their reflection unions. */
const clippedLights = new WeakMap<ExploredShapes, { shining: LightReach[]; inDarkness: Polygon[] }>();

/** Keeps the complete polygons available to rules and other consumers of the original shapes. */
export function lightsForStamp(shapes: ExploredShapes): { shining: readonly LightReach[]; inDarkness: readonly Polygon[] } | undefined {
  return clippedLights.get(shapes);
}

/**
 * The point each star-shaped polygon is seen from: every region's, every light's reach from its
 * flame and an area light's parts from their points. An area light's own outline and the area
 * its reflection lights are no star and are left out; a reflection told part by part adds its own (`recordedPolygons`).
 */
function fansOf(regions: readonly MapRegion[], lights: readonly LightReach[]): Map<Polygon, Point> {
  const fans = new Map<Polygon, Point>(regions.map((region) => [region.polygon, region.origin]));
  for (const light of lights) {
    if (light.parts) for (const part of light.parts) fans.set(part.polygon, part.origin);
    else fans.set(light.polygon, light.origin);
  }
  return fans;
}

/**
 * `shapes` whose polygons are worked out when first read: a drag records at most every 100 ms,
 * and a light's reflection may make them cost a union of its parts (`recordedPolygons`).
 */
function withPolygons(shapes: Omit<ExploredShapes, 'polygons'>, polygons: () => Polygon[]): ExploredShapes {
  let found: Polygon[] | null = null;
  return Object.defineProperty(shapes, 'polygons', { get: () => (found ??= polygons()), enumerable: true }) as ExploredShapes;
}

/**
 * What is recorded in a scene with ambient zones: the regions that see in darkness whole, and
 * for those that see by light the lights and the ambient light where it is lit, zone by zone.
 */
// ponytail: a sense that sees by light counts every lit level; one that sees bright light only would need the zones per level.
function withZones(regions: readonly MapRegion[], scene: AmbientLight, lights: readonly LightReach[], extras: Pick<ExploredShapes, 'except'> & { fans: Map<Polygon, Point> }): ExploredShapes | null {
  const byLight = regions.filter(seesByLight).map((region) => region.polygon);
  const inDarkness = regions.filter(seesInDarkness).map((region) => region.polygon);
  const clip = [...new Set([...byLight, ...inDarkness])];
  if (clip.length === 0) return null;
  const shining = byLight.length > 0 ? lights.filter((light) => !light.darkness) : [];
  const lit = (ambient: number): boolean => ambientLevel({ ...scene, ambient }) !== 'dark';
  const ambient = { base: lit(scene.ambient), zones: (scene.zones ?? []).map((zone) => ({ polygon: zone.polygon, lit: lit(zone.ambient) })) };
  return withPolygons({ clip, ...(byLight.length > 0 && { ambient }), ...extras }, () => [...recordedPolygons(shining, extras.fans), ...inDarkness]);
}

/**
 * The darkness sources of the scene, whose areas no sense records unless it sees in magical
 * darkness; nothing without one, so a scene without darkness records exactly as before.
 */
// ponytail: a light that outranks a darkness lights the players' picture inside it but is not recorded there; subtract the darkness per priority if a table misses it.
function magicalDarkness(regions: readonly MapRegion[], lights: readonly LightReach[]): Pick<ExploredShapes, 'except'> {
  const areas = lights.filter((light) => light.darkness).map((light) => light.polygon);
  if (areas.length === 0) return {};
  return { except: { areas, unless: regions.filter(({ sense }) => perceivedLevel(sense, 'magical-dark') !== null).map((region) => region.polygon) } };
}
