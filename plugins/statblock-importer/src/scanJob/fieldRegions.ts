import type { Rect } from '../geometry/rect';
import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import type { FieldPlaces } from '../scan/fiveE/fieldPlaces';
import type { StatblockFields } from './scanJobTypes';

/**
 * Where each value of a statblock was read on its page, in whole page points: per key (`stats.0` for
 * one score of a table) one rectangle per band of its box the value's words stand in. Kept with the
 * reading, so the page can show where a value came from; a reading made before has none.
 */
export type FieldRegions = Readonly<Record<string, readonly Rect[]>>;

/** The whole page points around a rectangle in page points. */
export function wholePoints([x0, y0, x1, y1]: Rect): Rect {
  return [Math.floor(x0), Math.floor(y0), Math.ceil(x1), Math.ceil(y1)];
}

/** The places of the values a statblock holds, from raster pixels into the whole page points around them; none where nothing was placed. */
export function regionsOf(places: FieldPlaces | undefined, scale: number, fields: StatblockFields): FieldRegions | undefined {
  if (!places) return undefined;
  const per = scale > 0 ? scale : 1;
  const out: Record<string, Rect[]> = {};
  for (const [key, rects] of Object.entries(places)) {
    if (rects.length === 0 || fields[key.split('.')[0] ?? ''] === undefined) continue;
    out[key] = rects.map((rect) => wholePoints([rect.x0 / per, rect.y0 / per, rect.x1 / per, rect.y1 / per]));
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Where the value Atlas's sheet names by `key` was read: its own place, else for a part of a value
 * (a column the reading could not tell apart) the whole value's; null where the reading has none.
 */
export function regionOf(statblock: { readonly regions?: FieldRegions }, key: string): readonly Rect[] | null {
  const { regions } = statblock;
  if (!regions) return null;
  const dot = key.indexOf('.');
  return regions[key] ?? (dot > 0 ? regions[key.slice(0, dot)] : undefined) ?? null;
}

function isRect(value: unknown): value is Rect {
  return Array.isArray(value) && value.length === 4 && value.every((item) => typeof item === 'number' && Number.isFinite(item));
}

/** Regions read back from a file: a key whose rectangles are not all four numbers is left out, and nothing is refused for it. */
export function parseRegions(value: unknown): FieldRegions | undefined {
  if (!isPlainRecord(value)) return undefined;
  const out: Record<string, readonly Rect[]> = {};
  for (const [key, rects] of Object.entries(value)) {
    if (Array.isArray(rects) && rects.length > 0 && rects.every(isRect)) out[key] = rects;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
