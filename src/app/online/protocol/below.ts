import { isCount, isSide, parseAsset, type AssetRef } from './asset.ts';
import { parseFog, type SharedFog } from './fog.ts';
import { parseSight, parseWalls, parseZones, type SharedSight, type SharedWall, type SharedZone } from './lighting.ts';
import { parseLookColour, parseLookName, parseLookTable, type SharedLooks } from './looks.ts';
import { isRecord } from './shape.ts';
import { COLOUR_PATTERN, MAX_TOKENS, TOKEN_ID_PATTERN } from './tokens.ts';

/** The most floors players see below theirs, as Atlas draws them. */
export const MAX_FLOORS_BELOW = 2;
/** The longest side of the grid the openings are told on, in texels. */
export const MAX_BELOW_TEXELS = 2_048;
/** The longest side of a world the openings are told on, in world pixels. */
const MAX_WORLD_SIDE = 1_000_000;

/** A size in world pixels. */
export interface SharedWorldSize {
  readonly width: number;
  readonly height: number;
}

/** A floor below: its world, and the id players tell it by. */
export interface SharedBelowWorld extends SharedWorldSize {
  readonly id: string;
}

/**
 * What players see through the open parts of their floor (transparent parts of its map, openings the GM drew):
 * where they are open, and one picture of what lies there. The picture holds nothing of the floors below but
 * what the openings show. It never says what a floor below is called or how many more there are.
 */
export interface SharedBelowView {
  /** The world the openings are laid on, from its origin: the floor's own map and those of the floors it shows. */
  readonly world: SharedWorldSize;
  /** The part of the grid that is open somewhere, in its texels: square, the longer side of `world` at most `MAX_BELOW_TEXELS` of them, never smaller than a world pixel. */
  readonly box: { readonly x: number; readonly y: number; readonly columns: number; readonly rows: number };
  /** A grey PNG over `box`, a pixel a texel: black the players' own floor, then a third of the way to white a floor for each floor below, white nothing at all. */
  readonly openings: AssetRef;
  /** The maps of the floors below over `box`, each only where the openings show it, transparent elsewhere. */
  readonly picture: AssetRef;
  /** The world of each floor the openings show, nearest first, and the random id it keeps while the scene is shared: what a page remembers of a floor is that floor's alone. */
  readonly floors: readonly SharedBelowWorld[];
}

/** The parts of a floor below that change seldom: of its walls those that stand between a light or an eye and the openings, its light zones and its fog where the openings show it. */
export interface SharedBelowGround {
  readonly walls: readonly SharedWall[];
  readonly zones: readonly SharedZone[];
  readonly fog: SharedFog;
}

/**
 * How a token on a floor below looks: its artwork, its ring's colour (null: no ring) and the look it wears, by
 * its name in the `below-sight` message's table (absent: Atlas's ring or none, and from older GMs). Its place and size are the sight's (`SightToken`).
 */
export interface SharedBelowToken {
  readonly id: string;
  readonly art: AssetRef | null;
  readonly ring: string | null;
  readonly look?: string;
  /** The token's colour for what its look dyes where `ring` is null (`SharedToken.lookColour`). */
  readonly lookColour?: string;
}

/** The parts of a floor below that change while it is played: the lights that reach the openings, the tokens that see that floor and those players see through the openings. */
export interface SharedBelowFloor extends Omit<SharedSight, 'lighting' | 'blind'> {
  /** The tokens players see there; every other one in `tokens` only sees. */
  readonly seen: readonly SharedBelowToken[];
}

export type BelowMessage =
  /** What players see below their floor in scene `scene`; null while they see nothing there. Added later: an older page shows nothing below. */
  | { readonly t: 'below'; readonly scene: string; readonly view: SharedBelowView | null }
  /** The ground of each floor of the last `below`, in its order. */
  | { readonly t: 'below-ground'; readonly scene: string; readonly floors: readonly SharedBelowGround[] }
  /** The lights and tokens of each floor of the last `below`, in its order, and the looks the tokens players see there wear. */
  | ({ readonly t: 'below-sight'; readonly scene: string; readonly floors: readonly SharedBelowFloor[] } & SharedLooks);

const isWorldSide = (value: unknown): value is number => typeof value === 'number' && value > 0 && value <= MAX_WORLD_SIDE;

function parseWorldSize(value: unknown): SharedWorldSize | null {
  return isRecord(value) && isWorldSide(value.width) && isWorldSide(value.height) ? { width: value.width, height: value.height } : null;
}

function parseBelowWorld(value: Record<string, unknown>): SharedBelowWorld | null {
  const size = parseWorldSize(value);
  return size === null || typeof value.id !== 'string' || !TOKEN_ID_PATTERN.test(value.id) ? null : { ...size, id: value.id };
}

/** The floors of a message, at most `MAX_FLOORS_BELOW`, each read by `read`; null when one is malformed. */
function floorsOf<T>(value: unknown, read: (floor: Record<string, unknown>) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length > MAX_FLOORS_BELOW) return null;
  const floors: T[] = [];
  for (const entry of value) {
    const floor = isRecord(entry) ? read(entry) : null;
    if (floor === null) return null;
    floors.push(floor);
  }
  return floors;
}

function parseBox(value: unknown): SharedBelowView['box'] | null {
  if (!isRecord(value)) return null;
  const { x, y, columns, rows } = value;
  if (!isCount(x, MAX_BELOW_TEXELS) || !isCount(y, MAX_BELOW_TEXELS) || !isSide(columns) || !isSide(rows)) return null;
  return x + columns <= MAX_BELOW_TEXELS && y + rows <= MAX_BELOW_TEXELS ? { x, y, columns, rows } : null;
}

/** A reference to one image, or null for a pyramid of tiles, a sound or anything malformed. */
function parseImage(value: unknown): AssetRef | null {
  const image = parseAsset(value);
  return image === null || image.tiles === true || image.segments === true ? null : image;
}

/** A `below` message's view, null where there is none, or undefined for anything malformed. */
function parseBelowView(value: unknown): SharedBelowView | null | undefined {
  if (value === null) return null;
  if (!isRecord(value)) return undefined;
  const world = parseWorldSize(value.world);
  const box = parseBox(value.box);
  const openings = parseImage(value.openings);
  const picture = parseImage(value.picture);
  const floors = floorsOf(value.floors, parseBelowWorld);
  if (world === null || box === null || openings === null || openings.mime !== 'image/png' || picture === null || floors === null || floors.length === 0) return undefined;
  return { world, box, openings, picture, floors };
}

function parseGround(value: Record<string, unknown>): SharedBelowGround | null {
  const walls = parseWalls(value.walls);
  const zones = parseZones(value.zones);
  const fog = parseFog(value.fog);
  return walls === null || zones === null || fog === undefined ? null : { walls, zones, fog };
}

function parseSeen(value: unknown): SharedBelowToken | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !TOKEN_ID_PATTERN.test(value.id)) return null;
  const art = value.art === null ? null : parseImage(value.art);
  if (value.art !== null && art === null) return null;
  const { ring } = value;
  const look = parseLookName(value.look);
  const lookColour = look === undefined ? undefined : parseLookColour(value.lookColour);
  return ring === null || (typeof ring === 'string' && COLOUR_PATTERN.test(ring)) ? { id: value.id, art, ring, ...(look !== undefined && { look }), ...(lookColour !== undefined && { lookColour }) } : null;
}

function parseBelowFloor(value: Record<string, unknown>): SharedBelowFloor | null {
  const sight = parseSight({ ...value, lighting: {} });
  if (sight === null || !Array.isArray(value.seen) || value.seen.length > MAX_TOKENS) return null;
  const seen = value.seen.map(parseSeen);
  return seen.includes(null) ? null : { lights: sight.lights, tokens: sight.tokens, held: sight.held, seen: seen as SharedBelowToken[] };
}

/** A message about the floors below the scene's, or null for anything malformed. */
export function parseBelow(value: Record<string, unknown>, scene: string): BelowMessage | null {
  if (value.t === 'below') {
    const view = parseBelowView(value.view);
    return view === undefined ? null : { t: 'below', scene, view };
  }
  if (value.t === 'below-ground') {
    const floors = floorsOf(value.floors, parseGround);
    return floors === null ? null : { t: 'below-ground', scene, floors };
  }
  const floors = floorsOf(value.floors, parseBelowFloor);
  return floors === null ? null : { t: 'below-sight', scene, floors, ...parseLookTable(value) };
}
