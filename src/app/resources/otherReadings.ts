/**
 * A token holds one value of a resource for each reading it was played with: the statblock field
 * that gives its maximum and the way it counts, which a played campaign's system may choose
 * otherwise than the map's collection. `resources` holds the one that applies, `otherReadings` the
 * rest, and nothing is ever worked out from one reading for another. A file always holds the
 * collection's in `resources` (`atHome`), where every Atlas looks for it; a resource the collection
 * does not track has none there but what lay there before (`UNTRACKED`).
 */
import { isFiniteNumber, isRecord } from '../utils/guards';
import { UNTRACKED, type HeldValue, type Reading, type ReadingValues, type ResourceDefinition, type ResourceDirection, type ResourceHolder } from './resourceTypes';

const DIRECTIONS: readonly ResourceDirection[] = ['drains', 'fills', 'static'];

/** The way a reading counts and its statblock field, as a statblock is asked for it; null for a number no rules track. */
export function readingParts(reading: Reading): Pick<ResourceDefinition, 'field' | 'direction'> | null {
  if (reading === UNTRACKED) return null;
  const end = reading.indexOf(':');
  return { direction: reading.slice(0, end) as ResourceDirection, field: reading.slice(end + 1) };
}

export const isReading = (raw: unknown): raw is Reading =>
  raw === UNTRACKED || (typeof raw === 'string' && DIRECTIONS.some((direction) => raw.startsWith(`${direction}:`)));

/** A value alone, without what else its record holds. */
export const heldOf = ({ current, max, maxByHand }: HeldValue): HeldValue => ({ current, max, ...(maxByHand && { maxByHand }) });

/** What the token shows of `key`, and whether its maximum was set by hand; undefined when it holds none. */
export function heldValue(token: ResourceHolder, key: string): HeldValue | undefined {
  const value = token.resources?.[key];
  return value && heldOf({ ...value, ...(token.overriddenMax?.includes(key) && { maxByHand: true }) });
}

/** `record` with `key` set to `value`, or without it; undefined for an empty one. */
function withEntry<V>(record: Readonly<Record<string, V>> | undefined, key: string, value: V | undefined): Record<string, V> | undefined {
  const next: Record<string, V> = { ...record };
  delete next[key];
  if (value !== undefined) next[key] = value;
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * The token showing `key` by the reading `to` where it showed it by `from`: that value is put
 * aside, and what it holds by `to` comes forward, or `start` where it holds none by it yet.
 * `home` is the reading of its collection.
 */
export function turned<T extends ResourceHolder>(token: T, key: string, from: Reading, to: Reading, home: Reading, start?: HeldValue): T {
  const now = heldValue(token, key);
  const { [to]: value = start, ...others }: ReadingValues = { ...token.otherReadings?.[key], ...(now && { [from]: now }) };
  const byHand = (token.overriddenMax ?? []).filter((each) => each !== key);
  if (value?.maxByHand) byHand.push(key);
  const next = {
    ...token,
    resources: withEntry(token.resources, key, value && { current: value.current, max: value.max }),
    overriddenMax: byHand.length > 0 ? byHand : undefined,
    otherReadings: withEntry(token.otherReadings, key, Object.keys(others).length > 0 ? others : undefined),
    shownReadings: withEntry(token.shownReadings, key, to === home ? undefined : { home, shown: to }),
  };
  for (const field of ['resources', 'overriddenMax', 'otherReadings', 'shownReadings'] as const) if (next[field] === undefined) delete next[field];
  return next;
}

/** The token as its collection's rules hold it, as files keep it. */
export function atHome<T extends ResourceHolder>(token: T): T {
  let next = token;
  for (const [key, { home, shown }] of Object.entries(token.shownReadings ?? {})) next = turned(next, key, shown, home, home);
  return next;
}

/** A value with a finite current and maximum, as files hold it; null for anything else. */
export function readHeldValue(raw: unknown): HeldValue | null {
  if (!isRecord(raw) || !isFiniteNumber(raw.current) || !isFiniteNumber(raw.max)) return null;
  return { current: raw.current, max: raw.max, ...(raw.maxByHand === true && { maxByHand: true as const }) };
}

/** A resource's values by reading, as files hold them; one that cannot be read is left out. */
export function readReadingValues(raw: unknown): ReadingValues {
  return Object.fromEntries(Object.entries(isRecord(raw) ? raw : {}).flatMap(([reading, entry]): [Reading, HeldValue][] => {
    const value = isReading(reading) ? readHeldValue(entry) : null;
    return value ? [[reading as Reading, value]] : [];
  }));
}

/** The other readings a file holds, by resource; undefined for none. */
export function readOtherReadings(raw: unknown): Record<string, ReadingValues> | undefined {
  const readings = Object.entries(isRecord(raw) ? raw : {}).map(([key, values]): [string, ReadingValues] => [key, readReadingValues(values)]);
  const held = readings.filter(([, values]) => Object.keys(values).length > 0);
  return held.length > 0 ? Object.fromEntries(held) : undefined;
}
