import { isSide, parseAsset, type AssetRef } from './asset.ts';
import { drawingsField, type BookMapDrawings } from './bookDrawings.ts';
import { MAX_MAP_TITLE } from './bookMap.ts';
import { isMapId, isSignId, locksField, parseEntrances, parseMapSigns, type MapEntrance, type MapLock, type MapSign } from './bookPlaces.ts';
import { bookLine } from './bookText.ts';
import { veilField, type BookMapVeil } from './bookVeil.ts';
import { isRecord } from './shape.ts';

export { MAX_MAP_ENTRANCES, MAX_MAP_SIGNS, isMapId, parseEntrances, parseMapEntrance, parseMapSign, parseMapSigns, type MapEntrance, type MapLock, type MapSign } from './bookPlaces.ts';
export type { BookMapDrawings } from './bookDrawings.ts';

/** The most maps the book holds besides the world map, however a player comes to them. */
export const MAX_BOOK_MAPS = 32;

/** A player opens a sign of the world map (`MapSign.id`): the first time, that finds it, as `pin-found` does at the table. */
export interface PlayerSignFound {
  readonly t: 'sign-found';
  readonly sign: string;
}

/**
 * A map the world map leads into through the GM's pins: an image by hash, its size in pixels, its
 * name, its own entrances, closed ways and signs (none from an older GM), the drawings on it, and what
 * hides part of it from players (`BookMapVeil`), which only a page that draws it is sent. Another world
 * map of the campaign and another floor of a scene are such maps too, which no entrance need lead to
 * (`BookMapOrder`).
 */
export interface BookNestedMap {
  readonly id: string;
  readonly title: string;
  readonly image: AssetRef;
  readonly width: number;
  readonly height: number;
  readonly entrances: readonly MapEntrance[];
  readonly locks?: readonly MapLock[];
  readonly signs?: readonly MapSign[];
  readonly drawings?: BookMapDrawings;
  readonly veil?: BookMapVeil;
}

/**
 * How the maps of a book lie beside each other, by their ids: `worlds`, the campaign's world maps in
 * the GM's order, where it has more than one; `floors`, for each scene players may see several floors
 * of, those floors from the lowest up. Neither says how many floors a scene has that players may not see.
 */
export interface BookMapOrder {
  readonly worlds?: readonly string[];
  readonly floors?: readonly (readonly string[])[];
}

/** A player's `sign-found` message, or null for anything malformed. */
export const parseSignFound = (value: Record<string, unknown>): PlayerSignFound | null => (isSignId(value.sign) ? { t: 'sign-found', sign: value.sign } : null);

export function parseNestedMap(value: unknown): BookNestedMap | null {
  if (!isRecord(value) || !isMapId(value.id) || !isSide(value.width) || !isSide(value.height)) return null;
  const image = parseAsset(value.image);
  const title = bookLine(value.title, MAX_MAP_TITLE);
  const entrances = parseEntrances(value.entrances);
  const signs = parseMapSigns(value.signs);
  const veil = veilField(value.veil);
  if (image === null || title === null || entrances === null || signs === null || veil === null) return null;
  return {
    id: value.id, title, image, width: value.width, height: value.height, entrances, ...locksField(value.locks), ...(signs.length > 0 && { signs }),
    ...drawingsField(value.drawings), ...(veil !== undefined && { veil }),
  };
}

/**
 * The maps a world map leads into, each id once; one that cannot be read is left out, and so is every
 * entrance to a map that is neither among them nor the world map itself (`rootId`). None named is
 * none; null for a list that is no list or longer than a book holds.
 */
export function parseNestedMaps(value: unknown, rootId: string | undefined): BookNestedMap[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_BOOK_MAPS) return null;
  const maps = new Map<string, BookNestedMap>();
  for (const entry of value) {
    const map = parseNestedMap(entry);
    if (map !== null && map.id !== rootId && !maps.has(map.id)) maps.set(map.id, map);
  }
  const known = (id: string): boolean => id === rootId || maps.has(id);
  return [...maps.values()].map((map) => ({ ...map, entrances: map.entrances.filter((entrance) => known(entrance.to)) }));
}

/** The entrances of the world map itself, of those `parseNestedMaps` kept: each leads to one of `maps`. */
export function rootEntrances(value: unknown, maps: readonly BookNestedMap[]): MapEntrance[] | null {
  const entrances = parseEntrances(value);
  return entrances === null ? null : entrances.filter((entrance) => maps.some((map) => map.id === entrance.to));
}

/** The maps of a list that are among `known`, each once; none where fewer than two are, since one lies beside nothing. */
function beside(value: unknown, known: ReadonlySet<string>): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids = [...new Set(value.filter((id): id is string => isMapId(id) && known.has(id)))];
  return ids.length > 1 ? ids : undefined;
}

/** How a book's maps lie beside each other, of the maps in it: the world map (`rootId`) and `maps`. */
export function parseMapOrder(value: Record<string, unknown>, rootId: string | undefined, maps: readonly BookNestedMap[]): BookMapOrder {
  const known = new Set([...(rootId === undefined ? [] : [rootId]), ...maps.map((map) => map.id)]);
  const worlds = beside(value.worlds, known);
  const floors = (Array.isArray(value.floors) ? value.floors : []).flatMap((group) => {
    const ids = beside(group, known);
    return ids === undefined ? [] : [ids];
  });
  return { ...(worlds !== undefined && { worlds }), ...(floors.length > 0 && { floors }) };
}
