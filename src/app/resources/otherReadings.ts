/**
 * A token holds one value of a resource for each reading it was played with: the statblock field
 * that gives its maximum and the way it counts, which a played campaign's system may choose
 * otherwise than the map's collection. `resources` holds the one that applies, `otherReadings` the
 * rest; no rule set's value is ever worked out from another's. A file always holds the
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

/** Fields that are one unless a statblock has both (`readAlike`). `health` is none of them: it often stands beside `hp`. */
const ONE_FIELD: readonly string[] = ['hp', 'hitpoints'];

/** The other names of the field a reading is of. */
export function otherNames(reading: Reading): Reading[] {
  const parts = readingParts(reading);
  return parts && ONE_FIELD.includes(parts.field) ? ONE_FIELD.filter((field) => field !== parts.field).map((field): Reading => `${parts.direction}:${field}`) : [];
}

/** The other name `values` hold a reading by, where its field has two; undefined for none. */
export const otherNameIn = (values: object, reading: Reading): Reading | undefined => otherNames(reading).find((name) => name in values);

/** The name `values` hold a reading by: its own first. A creature with a value by each of two names has two fields. */
export const nameIn = (values: object, reading: Reading): Reading => (reading in values ? reading : otherNameIn(values, reading) ?? reading);

/**
 * By which reading the token shows `key`, where its collection reads it by `home`. A file names no reading for its
 * collection's number; that it was another then shows where the token holds one by `home` beside it. By the field's
 * other name it may be a field of its own, which `oneField` tells once it is known.
 */
export function shownReading({ shownReadings, otherReadings }: ResourceHolder, key: string, home: Reading, oneField: () => boolean | undefined): Reading {
  const mark = shownReadings?.[key];
  if (mark) return mark.shown;
  const others = otherReadings?.[key];
  return others && (others[home] || (otherNameIn(others, home) && oneField() !== false)) ? UNTRACKED : home;
}

/** All a token holds of a resource, by reading, where it shows it by `shown`. */
export function readingsHeld(token: ResourceHolder, key: string, shown: Reading): ReadingValues {
  const now = heldValue(token, key);
  return { ...token.otherReadings?.[key], ...(now && { [shown]: now }) };
}

/** What a token is to hold of a resource: every value by its reading, the one it shows, and its collection's. */
export interface Turn {
  readonly held: ReadingValues;
  readonly shown: Reading;
  readonly home: Reading;
  /** The two are names of one field on the creature's statblock. */
  readonly alike?: boolean;
}

const isEmpty = (record: object): boolean => Object.keys(record).length === 0;

/** `held` with a value it holds by the name `from` under the name `to`, where it has none by that. */
export function renamed(held: ReadingValues, from: Reading, to: Reading): ReadingValues {
  const { [from]: value, ...others } = held;
  return from === to || !value || held[to] ? held : { ...others, [to]: value };
}

/** The token holding the resources of `turns` as those say. */
export function turned<T extends ResourceHolder>(token: T, turns: Readonly<Record<string, Turn>>): T {
  const resources = { ...token.resources };
  const otherReadings = { ...token.otherReadings };
  const shownReadings = { ...token.shownReadings };
  const byHand = new Set(token.overriddenMax ?? []);
  for (const [key, { held, shown, home, alike }] of Object.entries(turns)) {
    const { [shown]: value, ...others } = held;
    if (value) resources[key] = { current: value.current, max: value.max };
    else delete resources[key];
    if (value?.maxByHand) byHand.add(key);
    else byHand.delete(key);
    if (isEmpty(others)) delete otherReadings[key];
    else otherReadings[key] = others;
    if (shown === home) delete shownReadings[key];
    else shownReadings[key] = { home, shown, ...(alike && { alike }) };
  }
  const { resources: _resources, overriddenMax: _byHand, otherReadings: _others, shownReadings: _shown, ...rest } = token;
  const next: ResourceHolder = rest;
  if (!isEmpty(resources)) next.resources = resources;
  if (byHand.size > 0) next.overriddenMax = [...byHand];
  if (!isEmpty(otherReadings)) next.otherReadings = otherReadings;
  if (!isEmpty(shownReadings)) next.shownReadings = shownReadings;
  return next as T;
}

/** The token as its collection's rules hold it, as files keep it; the same one where it shows nothing otherwise. */
export function atHome<T extends ResourceHolder>(token: T): T {
  if (!token.shownReadings) return token;
  const turns = Object.entries(token.shownReadings).map(([key, { home, shown, alike }]): [string, Turn] => {
    const held = readingsHeld(token, key, shown);
    return [key, { held: alike ? renamed(held, shown, home) : held, shown: home, home }];
  });
  return turned(token, Object.fromEntries(turns));
}

/** The token saying of what it holds by its collection's readings `before` that it is by those, wherever `now` they are others. */
export function namedBefore<T extends ResourceHolder>(token: T, before: ReadonlyMap<string, Reading>, now: ReadonlyMap<string, Reading>): T {
  const marks = [...before].filter(([key, reading]) => now.has(key) && now.get(key) !== reading && token.resources?.[key] && !token.shownReadings?.[key])
    .map(([key, reading]) => [key, { home: reading, shown: reading }] as const);
  return marks.length > 0 ? { ...token, shownReadings: { ...token.shownReadings, ...Object.fromEntries(marks) } } : token;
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
