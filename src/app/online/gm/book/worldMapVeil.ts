import type { SharedFogOperation, SharedMapPlacement } from '../../protocol/index.ts';
import { fogCoverage, type FogCoverage } from '../../../fog/fogCoverage';
import { fogCoversBox } from '../../../fog/fogCoversBox';
import { readFogLook, type FogLook } from '../../../fog/fogLook';
import { unitScaleOf } from '../../../lighting/lightingUnits';
import { lightZoneList } from '../../../lighting/lightZones';
import { readSceneLighting } from '../../../lighting/sceneLightingOptions';
import { onLevel, type SceneLevels } from '../../../levels/sceneLevels';
import type { TokenEntity } from '../../../types';
import type { GridState } from '../../../types/gridTypes';
import type { LightZone, SceneLighting } from '../../../types/lightingTypes';
import { mapShownAt } from '../../../vision/doorSight';
import { SEES_ALL, type AmbientLight } from '../../../vision/sight';
import type { FogOperation } from '../../../types/fogTypes';
import type { Point } from '../../../types/visionTypes';
import { isRecord } from '../../../utils/guards';
import { rememberedAt, type MaskAlpha } from '../exploredMaskAlpha.ts';
import { sightHides } from '../floorEyes.ts';
import type { MapSize } from '../moveCheck.ts';
import type { GroundLight } from './litGround.ts';
import { hexColour } from '../scenePicture.ts';
import { SharedFogLog } from '../sharedFogLog.ts';

/** What a player remembers of a lit floor: the memory as saved (a PNG data URL), read as shares over the floor's world. */
export interface Remembered {
  readonly mask: string;
  readonly remembered: MaskAlpha;
}

/**
 * Whose memory each player sees of a lit floor, as the table chooses it (`floorEyes`): the party's
 * for everyone (null: nothing remembered), or each player's own (a player without one remembers nothing).
 */
export type Memories = { readonly party: Remembered | null } | { readonly own: ReadonlyMap<string, Remembered> };

/** What players remember of a lit floor, and the colours the scene shows it in. */
export interface WorldMapMemory {
  readonly memories: Memories;
  readonly explored?: string;
  readonly unexplored?: string;
}

/**
 * A lit scene whose players see all of it (no token there has sight): the map as its ambient light
 * and its light zones show it, by the table's rule for what light shows (`ambient`, the zones in it),
 * and as the lights that shine there do (`lights`; none where none does).
 */
export interface WorldMapLight {
  readonly ambient: AmbientLight;
  readonly colour?: string;
  /** The floor's zones as the table reads them, and how far a darker one's soft edge reaches past its outline (half a cell). */
  readonly zones: readonly LightZone[];
  readonly zoneEdge: number;
  readonly lights: readonly GroundLight[];
}

/** How a veil's fog looks, and where the floor's image lies in the scene's world (`floorPlacement`). */
interface VeilPlace {
  readonly look: FogLook;
  readonly placement: SharedMapPlacement;
}

/**
 * Fog over all of a map: its fog cannot be read, or is more than one message carries. Nothing of the
 * map shows, so nothing of its light or memory goes with it.
 */
export interface CoveredWhole extends VeilPlace {
  readonly fog: null;
  readonly covered: null;
  readonly memory?: never;
  readonly light?: never;
}

/**
 * The fog over part of a map (none at all on a lit scene), as players are sent it in the scene's
 * world, and what it covers; on a lit scene what its light shows where players see all of it
 * (`light`), else darkness wherever a player remembers nothing (`memory`, as at the table with no
 * token of theirs in sight).
 */
export interface PartlyCovered extends VeilPlace {
  readonly fog: readonly SharedFogOperation[];
  readonly covered: FogCoverage;
  readonly memory?: WorldMapMemory;
  readonly light?: WorldMapLight;
}

/** What players' view of a map of the world map hides, as the table hides it, read from its scene file. Never sent as such (`bookVeilOf`). */
export type WorldMapVeil = CoveredWhole | PartlyCovered;

/** A veil of fog over all of a map, in its look and place. */
export const coveredWhole = ({ look, placement }: VeilPlace): CoveredWhole => ({ fog: null, covered: null, look, placement });

/** How players see a lit floor: all of it, by its light, or what each remembers (`Memories`). */
export type LitSight = 'all' | Memories;

/** A floor's fog as players are sent it, and what it covers; null for both where it covers all of the map. */
export type FloorFog = Pick<CoveredWhole, 'fog' | 'covered'> | Pick<PartlyCovered, 'fog' | 'covered'>;

/** The scene file a veil is read from, as the tree reads it. */
export interface VeiledScene {
  readonly state: Readonly<Record<string, unknown>>;
  readonly levels: SceneLevels;
}

const pointsOf = (flat: readonly number[]): Point[] => Array.from({ length: flat.length / 2 }, (_, index) => ({ x: flat[index * 2] ?? 0, y: flat[index * 2 + 1] ?? 0 }));

/** The fog as Atlas's replay reads it: each operation in the order sent, at its place in that order. */
function replayable(fog: readonly SharedFogOperation[]): Record<string, FogOperation> {
  const record: Record<string, FogOperation> = {};
  fog.forEach((sent, index) => {
    const base = { id: `veil-${index}`, kind: 'fog' as const, timestamp: index, isErasing: sent.erase };
    record[base.id] = sent.type === 'rectangle' ? { ...base, type: 'rectangle', x: sent.x, y: sent.y, width: sent.width, height: sent.height }
      : sent.type === 'brush' ? { ...base, type: 'brush', points: pointsOf(sent.points), brushRadius: sent.radius }
        : { ...base, type: 'lasso', points: pointsOf(sent.points) };
  });
  return record;
}

/** The entries of a record of scene objects on floor `floor` (null: the scene has one); an entry that is no object counts, as the fog's reader has it. */
export function onFloor(objects: Readonly<Record<string, unknown>>, kind: string, floor: string | null, levels: SceneLevels): Record<string, unknown> {
  const all = isRecord(objects[kind]) ? objects[kind] : {};
  return Object.fromEntries(Object.entries(all).filter(([, entry]) => !isRecord(entry) || floor === null || onLevel(entry, floor, levels)));
}

/**
 * The fog of floor `floor` as players are sent it (`SharedFogLog`: a long log folded into the outlines
 * it comes to), without the ids a delta names operations by, and what it covers. An operation that
 * cannot be read leaves the fog unreadable, which covers all of the map.
 */
export function floorFog({ state, levels }: VeiledScene, floor: string | null): FloorFog {
  const objects = isRecord(state.objects) ? state.objects : {};
  const shared = new SharedFogLog().shared(onFloor(objects, 'fog', floor, levels) as Record<string, FogOperation>, (key) => key);
  if (shared === null) return { fog: null, covered: null };
  const fog = shared.map(({ id: _alias, ...operation }) => operation);
  try {
    return { fog, covered: fogCoverage(replayable(fog)) };
  } catch {
    return { fog: null, covered: null };
  }
}

/** Whether a scene is lit: players see what they remember of it, dark elsewhere. */
export const isLitScene = (scene: VeiledScene): boolean => readSceneLighting(scene.state.lighting).enabled;

/**
 * Whether players of a lit scene see it through their own eyes (`sightHides`: token vision on, and a
 * token on it that sees), so each remembers what they explored, rather than the party's.
 */
export function ownSightOn({ state }: VeiledScene): boolean {
  const objects = isRecord(state.objects) ? state.objects : {};
  const tokens = Object.fromEntries(Object.entries(isRecord(objects.tokens) ? objects.tokens : {}).filter(([, token]) => isRecord(token))) as Record<string, TokenEntity>;
  return sightHides({ lighting: readSceneLighting(state.lighting), objects: { tokens } });
}

/** A colour of the scene's lighting as players are sent it, where it names one. */
const colourOf = (colour: string | undefined): { colour?: string } => {
  const hex = colour === undefined ? null : hexColour(colour);
  return hex === null ? {} : { colour: hex };
};

/**
 * How floor `floor` of a lit scene shows to players who see all of it: its ambient light, between none
 * and daylight, and that light's colour, its light zones, whose soft edge reaches half a cell, and `lights`.
 */
function lightOf({ state, levels }: VeiledScene, floor: string | null, lighting: SceneLighting, lights: readonly GroundLight[]): WorldMapLight {
  const ambient = Number.isFinite(lighting.ambient) ? Math.min(1, Math.max(0, lighting.ambient)) : 0;
  const { litThreshold, brightThreshold } = lighting;
  const objects = isRecord(state.objects) ? state.objects : {};
  const zones = lightZoneList(onFloor(objects, 'lightZones', floor, levels) as Record<string, LightZone>);
  const grid = isRecord(state.grid) && typeof state.grid.size === 'number' ? (state.grid as Pick<GridState, 'size'>) : null;
  const level: AmbientLight = { ambient, ...(litThreshold !== undefined && { litThreshold }), ...(brightThreshold !== undefined && { brightThreshold }), ...(zones.length > 0 && { zones }) };
  return { ambient: level, ...colourOf(lighting.ambientColor), zones, zoneEdge: unitScaleOf(null, grid).cellSize / 2, lights };
}

/**
 * What players' view of floor `floor` hides: its fog, and on a lit scene (`sight`) the light that shows
 * all of it (with `lights`, those that shine there) or what players remember, in the scene's colours, unless fog covers all of it; none where
 * it hides nothing.
 */
export function veilOf(scene: VeiledScene, floor: string | null, fog: FloorFog, placement: SharedMapPlacement, sight: LitSight | undefined, lights: readonly GroundLight[] = []): WorldMapVeil | undefined {
  const look = readFogLook(scene.state.fogLook);
  if (fog.fog === null) return coveredWhole({ look, placement });
  if (sight === undefined && fog.covered.shape.length === 0) return undefined;
  const lighting = readSceneLighting(scene.state.lighting);
  const explored = colourOf(lighting.exploredColor).colour;
  const unexplored = colourOf(lighting.unexploredColor).colour;
  const lit: { memory?: WorldMapMemory; light?: WorldMapLight } = sight === undefined ? {}
    : sight === 'all' ? { light: lightOf(scene, floor, lighting, lights) }
      : { memory: { memories: sight, ...(explored !== undefined && { explored }), ...(unexplored !== undefined && { unexplored }) } };
  return { ...fog, look, placement, ...lit };
}

/** What `viewer` remembers of a lit floor; null: nothing. */
export function rememberedBy(memory: WorldMapMemory, viewer: string): Remembered | null {
  return 'party' in memory.memories ? memory.memories.party : (memory.memories.own.get(viewer) ?? null);
}

/** Whether players who see all of a lit map see it at a point: its light shows the map there, by the rule door badges follow (`mapShownAt`). */
const lightShows = (light: WorldMapLight, point: Point): boolean => mapShownAt(SEES_ALL, light.ambient, light.lights.map(({ reach }) => reach))(point);

/**
 * Whether some player may see a point of a map's world: no fog covers it and, on a lit map, someone
 * remembers something of it (where they do, only the map's image size tells, which the tree does not read).
 */
export function mayShowAt(veil: WorldMapVeil | undefined, point: Point): boolean {
  if (veil === undefined) return true;
  if (veil.covered === null || veil.covered.covers(point)) return false;
  if (veil.light !== undefined) return lightShows(veil.light, point);
  const memories = veil.memory?.memories;
  return memories === undefined || ('party' in memories ? memories.party !== null : memories.own.size > 0);
}

/**
 * Whether `viewer`'s view of a map shows it at a point of its world (`world`: the rectangle its image
 * fills there): no fog covers it, and on a lit map its light shows it there or they remember it. A map
 * without a veil shows all of it. Undefined where what they remember tells, and `world` is not known yet.
 */
export function shownAt(veil: WorldMapVeil | undefined, point: Point, world: MapSize | undefined, viewer: string): boolean | undefined {
  if (veil === undefined) return true;
  if (veil.covered === null || veil.covered.covers(point)) return false;
  if (veil.light !== undefined) return lightShows(veil.light, point);
  if (veil.memory === undefined) return true;
  const remembered = rememberedBy(veil.memory, viewer);
  if (remembered === null) return false;
  return world === undefined ? undefined : rememberedAt(remembered.remembered, world, point.x, point.y);
}

/** Whether `viewer`'s view of a map shows anything of it at all: some of it is neither under fog nor dark to them. `world`: the rectangle its image fills. */
export function showsAnything(veil: WorldMapVeil | undefined, world: MapSize, viewer: string): boolean {
  if (veil === undefined) return true;
  if (veil.covered === null) return false;
  if (veil.memory !== undefined && rememberedBy(veil.memory, viewer)?.remembered.alpha.some((share) => share > 0) !== true) return false;
  return !fogCoversBox({ minX: 0, minY: 0, maxX: world.width, maxY: world.height }, veil.covered);
}
