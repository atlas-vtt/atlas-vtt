import { MAX_MAP_TITLE, type MapPlace } from './bookMap.ts';
import { bookLine } from './bookText.ts';
import { pinIconField, pinLabelField, pinNameField } from './mapLayers.ts';
import { isRecord } from './shape.ts';

/** The most entrances, closed ways and signs one map of the book shows. */
export const MAX_MAP_ENTRANCES = 24;
export const MAX_MAP_SIGNS = 60;

/** A map's id: 96 bits in hex, made by the GM for each map the world map leads into. */
export const isMapId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{24}$/.test(value);

/**
 * A way from one map into another: where it stands (shares of its map's sides), the map it opens and
 * that map's name, and the face of the GM's pin it stands for (its icon as Atlas names it, the label of
 * a numbered or lettered pin), so players see the pin the GM placed. `name` is what the GM lets the map
 * show under it; a GM of level 20 names none where the pin shows no name, an older one never does.
 */
export interface MapEntrance extends MapPlace {
  readonly to: string;
  readonly title: string;
  readonly icon?: string;
  readonly label?: string;
  readonly name?: string;
}

/**
 * A way the GM shows but keeps closed: where it stands, its pin's face and the name the map shows under
 * it, where it shows one. It says nothing of what lies behind it. An older GM sends none.
 */
export interface MapLock extends MapPlace {
  readonly icon?: string;
  readonly label?: string;
  readonly name?: string;
}

/**
 * A pin the GM made readable on a map of the world map, as a table's readable pin is shared: where it
 * stands (shares of its map's sides), the face of the GM's pin, and the log entry that tells who found
 * it (null until someone did). `id` is an alias, never the pin's id in the GM's scene, and nothing of
 * its note comes with it but the `name` the GM lets the map show: a player opens it with `sign-found`,
 * and its note is read in that entry. `unmarked`: once found it bears no tick. An older GM sends none.
 */
export interface MapSign extends MapPlace {
  readonly id: string;
  readonly icon?: string;
  readonly label?: string;
  readonly name?: string;
  readonly unmarked?: true;
  readonly found: string | null;
}

const isShare = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;

export function parseMapEntrance(value: unknown): MapEntrance | null {
  if (!isRecord(value) || !isShare(value.x) || !isShare(value.y) || !isMapId(value.to)) return null;
  const title = bookLine(value.title, MAX_MAP_TITLE);
  return title === null ? null : { x: value.x, y: value.y, to: value.to, title, ...pinIconField(value.icon), ...pinLabelField(value.label), ...pinNameField(value.name) };
}

/** A map's entrances: none named is none, one that cannot be read is left out; null for a list that is no list or too long. */
export function parseEntrances(value: unknown): MapEntrance[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_MAP_ENTRANCES) return null;
  return value.map(parseMapEntrance).filter((entrance): entrance is MapEntrance => entrance !== null);
}

function parseMapLock(value: unknown): MapLock | null {
  if (!isRecord(value) || !isShare(value.x) || !isShare(value.y)) return null;
  return { x: value.x, y: value.y, ...pinIconField(value.icon), ...pinLabelField(value.label), ...pinNameField(value.name) };
}

/** A map's closed ways, as a field to spread: none for no list, and those that cannot be read left out. */
export function locksField(value: unknown): { locks?: MapLock[] } {
  if (!Array.isArray(value)) return {};
  const locks = value.slice(0, MAX_MAP_ENTRANCES).map(parseMapLock).filter((lock): lock is MapLock => lock !== null);
  return locks.length > 0 ? { locks } : {};
}

/** A sign's id and the log entry it names: 96 random bits in hex. */
export const isSignId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{24}$/.test(value);

export function parseMapSign(value: unknown): MapSign | null {
  if (!isRecord(value) || !isSignId(value.id) || !isShare(value.x) || !isShare(value.y) || (value.found !== null && !isSignId(value.found))) return null;
  return {
    id: value.id, x: value.x, y: value.y, ...pinIconField(value.icon), ...pinLabelField(value.label), ...pinNameField(value.name),
    ...(value.unmarked === true && { unmarked: true as const }), found: value.found,
  };
}

/** A map's signs: none named is none, one that cannot be read is left out, an id twice keeps the first; null for a list that is no list or too long. */
export function parseMapSigns(value: unknown): MapSign[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_MAP_SIGNS) return null;
  const signs = new Map<string, MapSign>();
  for (const entry of value) {
    const sign = parseMapSign(entry);
    if (sign !== null && !signs.has(sign.id)) signs.set(sign.id, sign);
  }
  return [...signs.values()];
}
