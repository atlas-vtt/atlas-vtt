/**
 * What a token holds of a resource by the rules it does not play by at the moment. A played
 * campaign's system may read a resource its collection has too from another statblock field, or
 * count it the other way (hit points `hp` against `hit_point`): the token then holds one value for
 * each, `resources` the one its map plays by and `otherReadings` the other. A change made to the
 * one is carried to the other when the token turns to it (`turned`), so nothing is lost by
 * playing. A file always holds the collection's in `resources` (`atHome`).
 */
import { isFiniteNumber, isRecord } from '../utils/guards';
import { isSpent, spentValue, startingValue, withCurrent } from './resourceValues';
import type { OtherReading, ResourceDefinition, ResourceDirection, ResourceHolder, ResourceReading, ResourceValue } from './resourceTypes';

const DIRECTIONS: readonly ResourceDirection[] = ['drains', 'fills', 'static'];

export const readingOf = ({ field, direction }: ResourceDefinition): ResourceReading => ({ field, direction });

/** Whether two rules read a resource off a statblock and count it alike, so that one value stands for both. */
export const sameReading = (a: ResourceReading, b: ResourceReading): boolean => a.field === b.field && a.direction === b.direction;

/**
 * `value`, which counts as `counts`, after what changed `before` into `now`, which count as
 * `nowCounts`: spent when that was spent, at its start when that was put back to its start, else
 * changed by as much, and never spent by an amount that did not spend the other. A smaller
 * maximum alone, which only cut `before`, is no change.
 */
export function carriedValue(value: ResourceValue, counts: Pick<ResourceReading, 'direction'>, before: ResourceValue, now: ResourceValue, nowCounts: Pick<ResourceReading, 'direction'>): ResourceValue {
  if (counts.direction === 'static' || nowCounts.direction === 'static') return value;
  const change = now.current - Math.min(before.current, now.max);
  if (change === 0) return value;
  if (isSpent(nowCounts, now)) return spentValue(counts, value.max);
  if (now.current === startingValue(nowCounts, now.max).current) return startingValue(counts, value.max);
  const next = withCurrent(value, value.current + (counts.direction === nowCounts.direction ? change : -change));
  if (!isSpent(counts, next)) return next;
  return withCurrent(next, counts.direction === 'drains' ? 1 : next.max - 1);
}

/** `token` with `key` set to `value` (undefined takes it off), its maximum by hand or not, and `other` beside it. */
export function withReading<T extends ResourceHolder>(token: T, key: string, value: ResourceValue | undefined, byHand: boolean, other: OtherReading | undefined): T {
  const { [key]: _value, ...resources } = token.resources ?? {};
  const { [key]: _other, ...others } = token.otherReadings ?? {};
  if (value) resources[key] = value;
  if (other) others[key] = other;
  const overridden = (token.overriddenMax ?? []).filter((each) => each !== key);
  if (byHand) overridden.push(key);
  const next = { ...token };
  if (Object.keys(resources).length > 0) next.resources = resources;
  else delete next.resources;
  if (overridden.length > 0) next.overriddenMax = overridden;
  else delete next.overriddenMax;
  if (Object.keys(others).length > 0) next.otherReadings = others;
  else delete next.otherReadings;
  return next;
}

/** The token turned to what it holds of `key` by the other rules, with what changed since it turned away carried over. */
export function turned<T extends ResourceHolder>(token: T, key: string): T {
  const other = token.otherReadings?.[key];
  if (!other) return token;
  const now = token.resources?.[key];
  const value = other.value && other.beside && now
    ? carriedValue(other.value, other.there, other.beside, now, other.here)
    : other.value;
  const next: OtherReading = {
    here: other.there,
    there: other.here,
    ...(now && { value: now }),
    ...(token.overriddenMax?.includes(key) && { byHand: true as const }),
    ...(value && { beside: value }),
    ...(!other.away && { away: true as const }),
    ...(other.unread && { unread: true as const }),
  };
  // At home, a campaign that knew no value leaves nothing to remember
  return withReading(token, key, value, other.byHand === true, next.away || next.value ? next : undefined);
}

/** The token as its collection's rules hold it, as files keep it. */
export function atHome<T extends ResourceHolder>(token: T): T {
  let next = token;
  for (const [key, other] of Object.entries(token.otherReadings ?? {})) if (other.away) next = turned(next, key);
  return next;
}

function readReading(raw: unknown): ResourceReading | null {
  if (!isRecord(raw) || typeof raw.field !== 'string') return null;
  const direction = DIRECTIONS.find((each) => each === raw.direction);
  return direction ? { field: raw.field, direction } : null;
}

const readValue = (raw: unknown): ResourceValue | undefined =>
  (isRecord(raw) && isFiniteNumber(raw.current) && isFiniteNumber(raw.max) ? { current: raw.current, max: raw.max } : undefined);

/** The readings a file holds; one that cannot be read is left out, and the campaign reads the statblock anew. */
export function readOtherReadings(raw: unknown): Record<string, OtherReading> | undefined {
  if (!isRecord(raw)) return undefined;
  const readings: Record<string, OtherReading> = {};
  for (const [key, entry] of Object.entries(raw)) {
    if (!isRecord(entry) || entry.away === true) continue;
    const here = readReading(entry.here);
    const there = readReading(entry.there);
    const value = readValue(entry.value);
    const beside = readValue(entry.beside);
    if (!here || !there || !value) continue;
    readings[key] = { here, there, value, ...(entry.byHand === true && { byHand: true }), ...(beside && { beside }), ...(entry.unread === true && { unread: true }) };
  }
  return Object.keys(readings).length > 0 ? readings : undefined;
}
