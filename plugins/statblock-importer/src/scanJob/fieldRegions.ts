import { overlapArea, type Rect } from '../geometry/rect';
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

/** A statblock's places as its reading keeps them: those on its own page, and on each further one. */
export interface Regioned {
  readonly page?: number;
  readonly regions?: FieldRegions;
  readonly regionsBeyond?: Readonly<Record<number, FieldRegions>>;
}

/**
 * Where the value Atlas's sheet names by `key` was read on the statblock's page, or on `page`: its own place, else for a
 * part of a value (a column the reading could not tell apart) the whole value's, and for a list those of its entries; null
 * where the reading has none.
 */
export function regionOf(statblock: Regioned, key: string, page = statblock.page): readonly Rect[] | null {
  const regions = page === statblock.page ? statblock.regions : statblock.regionsBeyond?.[page ?? 0];
  if (!regions) return null;
  const dot = key.indexOf('.');
  const entries = Object.entries(regions).flatMap(([path, rects]) => (path.startsWith(`${key}.`) ? rects : []));
  return regions[key] ?? (dot > 0 ? regions[key.slice(0, dot)] : undefined) ?? (entries.length > 0 ? entries : null);
}

/** Where one line of the sheet was read on `page`: the value `key` names, and nothing for a list named whole. */
export function placesAt(statblock: Regioned, key: string, page: number): readonly Rect[] | null {
  return (page === statblock.page ? statblock.regions : statblock.regionsBeyond?.[page])?.[key] ?? null;
}

/** The path of the value whose words `rects` on `page` cover most of; `null` where they stand in none. */
export function pathAt(statblock: Regioned, page: number, rects: readonly Rect[]): string | null {
  const regions = (page === statblock.page ? statblock.regions : statblock.regionsBeyond?.[page]) ?? {};
  const shared = (own: readonly Rect[]): number => own.reduce((sum, one) => sum + rects.reduce((all, other) => all + overlapArea(one, other), 0), 0);
  const [best] = Object.entries(regions).map(([path, own]) => [path, shared(own)] as const).filter(([, area]) => area > 0).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
  return best?.[0] ?? null;
}

function isRect(value: unknown): value is Rect {
  return Array.isArray(value) && value.length === 4 && value.every((item) => typeof item === 'number' && Number.isFinite(item));
}

/** The regions of further pages read back from a file. */
function parseRegionsBeyond(value: unknown): Readonly<Record<number, FieldRegions>> | undefined {
  if (!isPlainRecord(value)) return undefined;
  const pages = Object.entries(value).flatMap(([page, own]) => {
    const regions = /^\d+$/.test(page) ? parseRegions(own) : undefined;
    return regions ? [[Number(page), regions] as const] : [];
  });
  return pages.length > 0 ? Object.fromEntries(pages) : undefined;
}

const isSources = (value: unknown): value is Readonly<Record<string, string>> => isPlainRecord(value) && Object.values(value).every((path) => typeof path === 'string');

/** Where a kept statblock's values stand, read back from its file: nothing is refused for what cannot be read. */
export function placesOf(value: Readonly<Record<string, unknown>>): Regioned & { readonly tokenSources?: Readonly<Record<string, string>> } {
  const [regions, regionsBeyond] = [parseRegions(value.regions), parseRegionsBeyond(value.regionsBeyond)];
  return { ...(regions ? { regions } : {}), ...(regionsBeyond ? { regionsBeyond } : {}), ...(isSources(value.tokenSources) ? { tokenSources: value.tokenSources } : {}) };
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
