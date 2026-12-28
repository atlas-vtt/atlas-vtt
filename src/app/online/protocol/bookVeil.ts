import { parseAsset, type AssetRef } from './asset.ts';
import { parseFog, parseFogEdge, parseFogLook, type SharedFog, type SharedFogEdge, type SharedFogLook } from './fog.ts';
import { parseLevelFit, parseMapStretch, type SharedLevelFit, type SharedMapStretch } from './mapPlacement.ts';
import { parseZones, type SharedZone } from './lighting.ts';
import { isRecord } from './shape.ts';
import { COLOUR_PATTERN, MAX_COORDINATE } from './tokens.ts';

/**
 * What a player remembers of a lit map: their own explored memory, or the party's, as the GM's Atlas
 * saved it (a PNG, white, what is remembered as its alpha, over the rectangle from the world's origin
 * to the far corner of the floor's image), and the colours the scene gives what is remembered and what
 * is not. No `mask`: nothing is remembered, and the map is the unexplored colour all over.
 */
export interface BookMapMemory {
  readonly mask?: AssetRef;
  readonly explored?: string;
  readonly unexplored?: string;
}

/**
 * A lit map whose players see all of it, as the table shows a lit scene where no token has sight:
 * the map as its ambient light shows it (0 none, 1 daylight), in the ambient light's colour (white
 * where none is named), and as its light zones change that light, drawn as the table draws them
 * (Atlas's `ZoneMap`): later ones over earlier ones, each in its own light (its colour, else the
 * scene's) inside its outline and fading out over `zoneEdge` world pixels past it, half a grid cell.
 * The GM sends zones only for a floor with no wall that stops light: the table ends a zone at walls.
 * `lights` is what the lights that shine there add, drawn by the GM's Atlas as far as walls let them: a
 * PNG over the rectangle from the world's origin `lightsOver` wide and high, each point's colour the
 * light's and its alpha how strongly it lights the map (1 daylight). An older page reads neither and
 * shows the map by its ambient light alone.
 */
export interface BookMapLight {
  readonly ambient: number;
  readonly colour?: string;
  readonly zones?: readonly SharedZone[];
  readonly zoneEdge?: number;
  readonly lights?: AssetRef;
  readonly lightsOver?: { readonly width: number; readonly height: number };
}

/**
 * What hides part of a map of the book from players, as the table hides it: the floor's committed
 * fog in its scene's world (`SharedFog`; null covers all of the map), drawn with the GM's edge and
 * picture, and on a lit scene either the light players see all of it by (`light`) or what the player
 * remembers, with darkness wherever that holds nothing (`memory`, as at the table with no token of
 * theirs in sight), never both. `stretch` and `fit` place the map's image in that world as the scene
 * message does (`SharedMapPlacement`); neither names a map drawn as it is. A map with a veil goes only
 * to a page that said it draws one (`PlayerBookParts.fog`): any other page is sent no such map.
 */
export interface BookMapVeil {
  readonly fog: SharedFog;
  readonly edge?: SharedFogEdge;
  readonly look?: SharedFogLook;
  readonly memory?: BookMapMemory;
  readonly light?: BookMapLight;
  readonly stretch?: SharedMapStretch;
  readonly fit?: SharedLevelFit;
}

const isColour = (value: unknown): value is string => typeof value === 'string' && COLOUR_PATTERN.test(value);

const isSpan = (value: unknown): value is number => typeof value === 'number' && value > 0 && value <= MAX_COORDINATE;

/** A picture of a veil: a PNG read whole; null for anything else. */
function pngOf(value: unknown): AssetRef | null {
  const ref = parseAsset(value);
  return ref === null || ref.mime !== 'image/png' || ref.tiles === true ? null : ref;
}

function parseMemory(value: unknown): BookMapMemory | null {
  if (!isRecord(value)) return null;
  const mask = value.mask === undefined ? undefined : pngOf(value.mask);
  if (mask === null) return null;
  if ((value.explored !== undefined && !isColour(value.explored)) || (value.unexplored !== undefined && !isColour(value.unexplored))) return null;
  return { ...(mask !== undefined && { mask }), ...(isColour(value.explored) && { explored: value.explored }), ...(isColour(value.unexplored) && { unexplored: value.unexplored }) };
}

function parseLight(value: unknown): BookMapLight | null {
  if (!isRecord(value) || typeof value.ambient !== 'number' || !(value.ambient >= 0 && value.ambient <= 1)) return null;
  if (value.colour !== undefined && !isColour(value.colour)) return null;
  const zones = value.zones === undefined ? undefined : parseZones(value.zones);
  if (zones === null || zones?.some((zone) => zone.colour !== undefined && !isColour(zone.colour))) return null;
  const { zoneEdge } = value;
  const lights = value.lights === undefined ? undefined : pngOf(value.lights);
  const over = value.lightsOver;
  // Lights that cannot be read light nothing: the map is darker for it, never brighter.
  const lit = lights != null && isRecord(over) && isSpan(over.width) && isSpan(over.height) ? { lights, lightsOver: { width: over.width, height: over.height } } : {};
  if (zoneEdge !== undefined && !(typeof zoneEdge === 'number' && zoneEdge >= 0 && zoneEdge <= MAX_COORDINATE)) return null;
  return {
    ambient: value.ambient, ...(isColour(value.colour) && { colour: value.colour }), ...(zones !== undefined && { zones }), ...(typeof zoneEdge === 'number' && { zoneEdge }), ...lit,
  };
}

/**
 * A map's veil as a page reads it, or null where any part of it is malformed: a page then shows the
 * map nowhere, since drawn without its veil it would show what the veil hides.
 */
export function parseBookMapVeil(value: unknown): BookMapVeil | null {
  if (!isRecord(value)) return null;
  const fog = parseFog(value.fog);
  const edge = value.edge === undefined ? undefined : parseFogEdge(value.edge);
  const look = value.look === undefined ? undefined : parseFogLook(value.look);
  const memory = value.memory === undefined ? undefined : parseMemory(value.memory);
  const light = value.light === undefined ? undefined : parseLight(value.light);
  const stretch = value.stretch === undefined ? undefined : parseMapStretch(value.stretch);
  const fit = value.fit === undefined ? undefined : parseLevelFit(value.fit);
  if (fog === undefined || edge === null || look === null || memory === null || light === null || (memory !== undefined && light !== undefined) || stretch === null || fit === null) return null;
  return {
    fog, ...(edge !== undefined && { edge }), ...(look !== undefined && { look }), ...(memory !== undefined && { memory }),
    ...(light !== undefined && { light }), ...(stretch !== undefined && { stretch }), ...(fit !== undefined && { fit }),
  };
}

/** A map's veil where it names one: undefined for none, null for one that is malformed. */
export const veilField = (value: unknown): BookMapVeil | null | undefined => (value === undefined ? undefined : parseBookMapVeil(value));
