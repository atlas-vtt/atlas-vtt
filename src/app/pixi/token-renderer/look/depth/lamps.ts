import { linearColor } from '../../../../lighting/srgb';
import { DEFAULT_AMBIENT_COLOR } from '../../../../lighting/sceneLightingOptions';
import type { Point } from '../../../../types/visionTypes';
import type { WallSegment } from '../../../../types/wallTypes';
import { lightLineClear } from '../../../../lighting/lightLineClear';
import { lerp } from '../../../../utils/math';
import { inBox, polygonBox } from '../../../../vision/polygonBounds';
import { pointInPolygon } from '../../../../vision/visibility';
import type { EngineLight, EngineZone } from '../../../lighting/engine/types';
import { nearestOutlineWithin, outlineDistanceWithin, Reaches } from './lampReach';
import { EDGE, eased } from './lightEdge';

/** The way light falls on a token where no light of the scene says otherwise: from the top left of the map. */
export const SUN_FALL = [0.6, 0.8] as const;

/** What lights a scene, as the lighting engine draws it. */
export interface SceneLights {
  readonly lights: readonly EngineLight[];
  readonly ambient: number;
  readonly ambientColor?: string | undefined;
  readonly zones?: readonly EngineZone[] | undefined;
  /** The walls its zones' soft edges end at. */
  readonly walls?: readonly WallSegment[] | undefined;
}

/** A light that shapes a token: where it stands from the token's middle in token radii, along the map, and its share of the light there. */
export interface Lamp {
  /** Its light's key in the scene; null for the many that together shine as one. */
  readonly key: string | null;
  readonly x: number;
  readonly y: number;
  readonly share: number;
  /** Its hue, the strongest channel at 1. */
  readonly colour: readonly [number, number, number];
}

export interface TokenLight {
  /** The share of the light from nowhere, which falls as `SUN_FALL` does. */
  readonly sun: number;
  /** At most `MAX_LAMPS`: the strongest, and last all others as one. */
  readonly lamps: readonly Lamp[];
}

/** Lights that shape a token each by itself, and with them the one all others make together. */
const SINGLE = 2;
export const MAX_LAMPS = SINGLE + 1;
/** How high a light hangs over a token, in token radii: one right over it lights it from above, not from aside. */
export const LAMP_HEIGHT = 1.1;
/** How much higher it hangs for each radius it is away: a far lamp shapes a token from aside, never from below. */
export const LAMP_RISE = 0.5;
/** How far past a token its shadows reach at most, in token radii (`thrownBy`). */
export const LAMP_REACH = 0.6;
/** Light everyone has: in a dark that only a sense sees through, tokens keep the shape daylight gives them. */
const LEAST = 0.01;

export const DAYLIGHT: TokenLight = Object.freeze({ sun: 1, lamps: [] });

/** How far to either side of its edge a magical darkness swallows light bit by bit, in token radii: as much of the token as stands in it. */
const DUSK = 0.6;

/** What a magical darkness leaves of a light at `at`: nothing well within it, half on its edge, all once the token is out of it. */
function leftBy(darkness: EngineLight, at: Point, radius: number): number {
  const dusk = DUSK * radius;
  const away = Math.hypot(at.x - darkness.x, at.y - darkness.y) - darkness.dim;
  const { area } = darkness;
  const out = !area || area.length < 3 ? away
    : inBox(at, polygonBox(area)) && pointInPolygon(at, area) ? -outlineDistanceWithin(at, area, dusk)
      : Math.max(outlineDistanceWithin(at, area, dusk), away);
  return eased((out / dusk + 1) / 2);
}

const luminance = ([r, g, b]: readonly [number, number, number]): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** `colour` with its strongest channel at 1, as the eye sees it, like the art it falls on: the engine's colours are linear. */
function hue([r, g, b]: readonly [number, number, number]): [number, number, number] {
  const most = Math.max(r, g, b, 1e-6);
  return [(r / most) ** (1 / 2.2), (g / most) ** (1 / 2.2), (b / most) ** (1 / 2.2)];
}

/** The light that is at `at` without any lamp: the scene's, and in a zone its own, over the soft edge it has outside where no wall is. */
function ambientOn({ ambient, ambientColor = DEFAULT_AMBIENT_COLOR, zones = [], walls = [] }: SceneLights, at: Point, radius: number): number {
  let level = luminance(linearColor(ambientColor, ambient));
  const edge = EDGE * radius;
  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i]!;
    const margin = Math.max(zone.soft, edge);
    const box = polygonBox(zone.polygon);
    if (box.minX - at.x >= margin || at.x - box.maxX >= margin || box.minY - at.y >= margin || at.y - box.maxY >= margin) continue;
    if (inBox(at, box) && pointInPolygon(at, zone.polygon)) {
      level = lerp(level, luminance(linearColor(zone.ambientColor ?? ambientColor, zone.ambient)), 1);
      continue;
    }
    const nearest = nearestOutlineWithin(at, zone.polygon, margin);
    if (!nearest) continue;
    const share = 1 - eased(nearest.distance / margin);
    if (share > 0 && lightLineClear(walls, at, nearest.point)) {
      level = lerp(level, luminance(linearColor(zone.ambientColor ?? ambientColor, zone.ambient)), share);
    }
  }
  return level;
}

interface Reaching { readonly key: string; readonly strength: number; readonly x: number; readonly y: number; readonly colour: readonly [number, number, number] }

/** What the lights in `reaching` make together, each counted by `strength` at most. */
function together(reaching: readonly Reaching[], most: number, all: number): Lamp | null {
  const sum = [0, 0, 0, 0, 0, 0];
  for (const { strength, x, y, colour } of reaching) {
    const counted = Math.min(strength, most);
    [counted, x * counted, y * counted, ...colour.map((channel) => channel * counted)].forEach((value, i) => { sum[i]! += value; });
  }
  const [strength, x, y, r, g, b] = sum as [number, number, number, number, number, number];
  return strength > 0 ? { key: null, x: x / strength, y: y / strength, share: strength / all, colour: hue([r, g, b]) } : null;
}

type Zones = SceneLights['zones'];
const sameZones = (a: Zones = [], b: Zones = []): boolean => a === b || (a.length === b.length
  && a.every((zone, i) => zone.polygon === b[i]!.polygon && zone.ambient === b[i]!.ambient && zone.ambientColor === b[i]!.ambientColor && zone.soft === b[i]!.soft));

function sameDarkness(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Cached `ambientOn` at `at` while the scene's ambient, zones and walls stay. */
function cachedAmbient(scene: SceneLights, at: Point, radius: number, reaches: Reaches): number {
  const memo = reaches.ambientMemo;
  if (memo && memo.ambient === scene.ambient && memo.ambientColor === scene.ambientColor && memo.walls === scene.walls && sameZones(memo.zones, scene.zones)) {
    return memo.value;
  }
  const value = ambientOn(scene, at, radius);
  reaches.ambientMemo = { ambient: scene.ambient, ambientColor: scene.ambientColor, zones: scene.zones, walls: scene.walls, value };
  return value;
}

/**
 * The light that shapes a token of `radius` world pixels at `at`, as the lighting draws it on the floor there. A light
 * behind a wall tells it nothing. Nothing jumps as a token or a light moves: a light goes as the token leaves it, from
 * the first part of it to the last, and the strongest count each by what they have over the
 * strongest of the others, with which they share the rest. `reaches` is what the token keeps of the lights between two calls.
 */
export function lightOn(scene: SceneLights, at: Point, radius: number, texel = 1, reaches = new Reaches()): TokenLight {
  const reachesChanged = reaches.sync(scene.lights, at, radius, texel, scene.walls);
  const edge = DUSK * radius;
  let left: number[] | null = null;
  for (let i = 0; i < scene.lights.length; i++) {
    const light = scene.lights[i]!;
    if (!light.darkness) continue;
    const dx = at.x - light.x;
    const dy = at.y - light.y;
    const limit = light.dim + edge;
    if (Math.abs(dx) >= limit || Math.abs(dy) >= limit || Math.hypot(dx, dy) >= limit) continue;
    left ??= [];
    left.push(light.priority ?? 0, leftBy(light, at, radius));
  }
  const nextDarkness = left ?? [];
  const darknessChanged = !sameDarkness(reaches.darknessMemo, nextDarkness);
  if (darknessChanged) reaches.darknessMemo = nextDarkness;
  const cached = reaches.resultMemo as TokenLight | null;
  if (cached && !reachesChanged && !darknessChanged) {
    if (cached === DAYLIGHT) return DAYLIGHT;
    const memo = reaches.ambientMemo;
    if (memo && memo.ambient === scene.ambient && memo.ambientColor === scene.ambientColor && memo.walls === scene.walls && sameZones(memo.zones, scene.zones)) {
      return cached;
    }
  }
  const reaching: Reaching[] = [];
  let sum = 0;
  let whole = 0;
  for (let i = 0; i < scene.lights.length; i++) {
    const light = scene.lights[i]!;
    if (light.darkness) continue;
    let swallowed = 1;
    if (left) {
      const priority = light.priority ?? 0;
      for (let j = 0; j < left.length; j += 2) {
        if (left[j]! >= priority && left[j + 1]! < swallowed) swallowed = left[j + 1]!;
      }
    }
    const reach = swallowed > 0 ? reaches.reach(light.key) : null;
    if (!reach) continue;
    const within = swallowed * reach.within;
    const strength = luminance(light.color) * reach.given * within;
    if (strength <= 0) continue;
    sum += strength;
    whole += strength * within;
    reaching.push({ key: light.key, strength, x: (reach.from.x - at.x) / radius, y: (reach.from.y - at.y) / radius, colour: light.color });
  }
  if (reaching.length === 0) {
    reaches.resultMemo = DAYLIGHT;
    return DAYLIGHT;
  }
  reaching.sort((a, b) => b.strength - a.strength);
  let darkLeast = 1;
  if (left) {
    for (let j = 1; j < left.length; j += 2) if (left[j]! < darkLeast) darkLeast = left[j]!;
  }
  const ambient = darkLeast * cachedAmbient(scene, at, radius, reaches) + LEAST;
  // In the dark even a little of a light is most of what there is: what the lamps give comes in with how far the token is in their light.
  const all = ((sum + ambient) * sum) / whole;
  const common = reaching[SINGLE]?.strength ?? 0;
  const lamps = reaching.slice(0, SINGLE).map(({ key, strength, x, y, colour }): Lamp => ({ key, x, y, share: (strength - common) / all, colour: hue(colour) }));
  const others = common > 0 ? together(reaching, common, all) : null;
  const shown = others ? [...lamps, others] : lamps;
  const result: TokenLight = { sun: shown.reduce((rest, { share }) => rest - share, 1), lamps: shown };
  reaches.resultMemo = result;
  return result;
}
