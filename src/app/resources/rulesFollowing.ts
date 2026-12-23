/**
 * One token following the rules its map plays by: it shows what it holds by their reading of each
 * resource (`otherReadings.ts`), and starts what it never held by it from its statblock
 * (`followedToken`, pure; `followStatblockResources` reads the statblocks it wants).
 */
import { shownFieldsOf } from '../statblocks/model/resolvedTypes';
import { playedResources, readingOf, readingsOf, type ResourceRules } from './collectionResources';
import { nameIn, otherNameIn, otherNames, readingParts, readingsHeld, renamed, shownReading, turned, type Turn } from './otherReadings';
import { matchingKey } from './resourceFields';
import type { FieldMeanings } from '../statblocks/resolve/fieldMeanings';
import { isSpent, spentValue, startingValue, withCurrent } from './resourceValues';
import { syncedResources, type StatblockFields } from './statblockResourceSync';
import { UNTRACKED, type HeldValue, type Reading, type ReadingValues, type ResourceDefinition, type ResourceHolder, type ResourceValue } from './resourceTypes';

export interface LinkedToken extends ResourceHolder {
  statblockPath?: string | undefined;
}

/** How the collection of a map reads its resources, by key; none while it is not known, since a stand-in's say nothing of what tokens hold. */
export type CollectionReadings = ReadonlyMap<string, Reading>;

export const collectionReadings = ({ collection, known }: ResourceRules): CollectionReadings => new Map(known ? collection.map((each) => [each.key, readingOf(each)]) : []);

export interface Followed<T> {
  token: T;
  /** The token's statblock has to be read before it holds everything by the rules. */
  wantsStatblock: boolean;
}

/** What the statblock starts a resource with; `kept` where it says nothing of it, undefined where it says there is none. */
function startOf(definition: ResourceDefinition, statblock: StatblockFields | null, kept: ResourceValue | undefined): ResourceValue | undefined {
  const fields = statblock ? shownFieldsOf(statblock) : {};
  return syncedResources({ ...(kept && { resources: { [definition.key]: kept } }) }, fields, [definition], statblock?.meanings, statblock?.emptyFields, (_definition, _held, start) => start)[definition.key];
}

/**
 * What a token starts with by a reading it holds nothing by: what its statblock gives, full, or
 * spent where it is spent by the reading it comes from (`held` by `from`). A statblock that says
 * nothing of the resource leaves its maximum as it is.
 */
function started(definition: ResourceDefinition, statblock: StatblockFields | null, held: HeldValue | undefined, from: Reading): HeldValue | undefined {
  const kept = held && startingValue(definition, held.max);
  const start = startOf(definition, statblock, kept);
  if (!start || !held) return start;
  return { ...(isSpent(readingParts(from) ?? definition, held) ? spentValue(definition, start.max) : start), ...(start === kept && held.maxByHand && { maxByHand: true as const }) };
}

/**
 * What a token's value by its collection's reading `from` is once the collection reads the resource by `definition`:
 * the creature is as full or as hurt as it was. Full stays full and spent stays spent. In between the number stays
 * where the way of counting does; where it turned round, what was left is now what is gone. A maximum by hand stays.
 */
function carried(definition: ResourceDefinition, statblock: StatblockFields | null, held: HeldValue, from: Reading): HeldValue | undefined {
  const start = startOf(definition, held.maxByHand ? null : statblock, startingValue(definition, held.max));
  const before = readingParts(from) ?? definition;
  if (!start || definition.direction === 'static') return start;
  const full = held.current === startingValue(before, held.max).current;
  const left = before.direction === definition.direction ? held.current : held.max - held.current;
  const value = isSpent(before, held) ? spentValue(definition, start.max) : full ? start : withCurrent(start, left);
  return { ...value, ...(held.maxByHand && { maxByHand: true as const }) };
}

/** Whether two readings are one for a creature with the statblock `record`: the same, or by the two names of a field it has but once. */
export function readAlike(record: Readonly<Record<string, unknown>>, a: Reading, b: Reading, meanings?: FieldMeanings): boolean {
  if (a === b || !otherNames(a).includes(b)) return a === b;
  return matchingKey(record, readingParts(a)!.field, meanings) === matchingKey(record, readingParts(b)!.field, meanings);
}

/**
 * `token` by `rules`. `statblock` is undefined while it was not read, null where there is none to
 * read; without it the token does what it can and says it wants it.
 */
export function followedToken<T extends LinkedToken>(token: T, rules: ResourceRules, statblock: StatblockFields | null | undefined): Followed<T> {
  // What the map's own collection reads is not known: nothing can be put aside or started without a guess
  if (!rules.known) return { token, wantsStatblock: false };
  const read = statblock ?? null;
  const fields = read ? shownFieldsOf(read) : {};
  /** The name a value is held by a reading under: its field's other one only where the creature has that field but once. */
  const nameOf = (held: ReadingValues, reading: Reading): Reading => {
    const name = nameIn(held, reading);
    return readAlike(fields, name, reading, read?.meanings) ? name : reading;
  };
  const unread = Boolean(token.statblockPath) && statblock === undefined;
  const applying = new Map(playedResources(rules).map((definition) => [definition.key, definition]));
  const turns: Record<string, Turn> = {};
  let wantsStatblock = false;
  for (const key of new Set([...applying.keys(), ...rules.collection.map((each) => each.key), ...Object.keys(token.shownReadings ?? {})])) {
    const { home, shown } = readingsOf(rules, key);
    const mark = token.shownReadings?.[key];
    const others = token.otherReadings?.[key] ?? {};
    if (unread && !mark && !others[home] && otherNameIn(others, home)) {
      wantsStatblock = true;
      continue;
    }
    const twoNames = otherNames(home).includes(shown);
    // Whether the two names are one field is the statblock's to say, once
    if (unread && twoNames && mark?.shown !== shown) {
      wantsStatblock = true;
      continue;
    }
    const alike = twoNames && (unread ? mark?.alike === true : readAlike(fields, home, shown, read?.meanings));
    let from = shownReading(token, key, home, () => readAlike(fields, home, otherNames(home)[0]!, read?.meanings));
    const own = rules.collection.find((each) => each.key === key);
    const definition = applying.get(key) ?? own;
    let held = readingsHeld(token, key, from);
    let gained = false;
    // What it holds by the collection's reading under the field's other name goes under the collection's, unless that name is asked for
    const twin = held[home] ? undefined : otherNameIn(held, home);
    if (twin && twin !== shown) {
      if (unread && !mark?.alike) {
        wantsStatblock = true;
        continue;
      }
      if (mark?.alike || readAlike(fields, twin, home, read?.meanings)) {
        held = renamed(held, twin, home);
        if (from === twin) from = home;
        gained = true;
      }
    }
    // Of a number that names no reading beside one that does, the named one tells how the creature is
    const known = nameOf(held, home);
    const last = from === UNTRACKED && held[known] ? known : from;

    // The collection reads it otherwise since the token heard of it last
    const old = mark?.home ?? home;
    const was = nameOf(held, old);
    const before = mark && mark.home !== home ? held[was] : undefined;
    if (before && own && !held[home]) {
      if (unread && (!before.maxByHand || was !== old || otherNameIn(held, home))) {
        wantsStatblock = true;
        continue;
      }
      const value = held[nameOf(held, home)] ? undefined : carried(own, read, before, was);
      if (value) held[home] = value;
      gained ||= value !== undefined;
    }
    if (!held[shown] && (definition || otherNameIn(held, shown))) {
      if (unread) {
        wantsStatblock = true;
        continue;
      }
      held = renamed(held, nameOf(held, shown), shown);
      const start = definition && !held[shown] ? started(definition, read, from === shown ? undefined : held[last], last) : undefined;
      if (start) held[shown] = start;
      gained ||= start !== undefined;
    }
    if (gained || from !== shown || mark?.home !== (home === shown ? undefined : home) || (mark?.alike === true) !== alike) turns[key] = { held, shown, home, alike };
  }
  return { token: Object.keys(turns).length > 0 ? turned(token, turns) : token, wantsStatblock };
}

/** Where linked tokens are read and changed: the map's store. */
export interface ResourceTokens {
  tokens(): Readonly<Record<string, LinkedToken>>;
  apply(entries: Array<{ id: string; changes: ResourceHolder }>): void;
}

/**
 * Every token follows the rules its map plays by: at once as far as it needs no statblock, and
 * again with the statblocks the rest want. `rules` is read each time, since they may change while
 * the statblocks are read.
 */
export async function followStatblockResources(
  host: ResourceTokens,
  rules: () => ResourceRules,
  readStatblock: (path: string) => Promise<StatblockFields | null>,
): Promise<void> {
  const settle = (statblocks: ReadonlyMap<string, StatblockFields | null>): Set<string> => {
    const now = rules();
    const wanted = new Set<string>();
    const entries: Parameters<ResourceTokens['apply']>[0] = [];
    for (const [id, token] of Object.entries(host.tokens())) {
      const followed = followedToken(token, now, token.statblockPath ? statblocks.get(token.statblockPath) : null);
      if (followed.wantsStatblock && token.statblockPath) wanted.add(token.statblockPath);
      const { resources, overriddenMax, otherReadings, shownReadings } = followed.token;
      if (followed.token !== token) entries.push({ id, changes: { resources: resources ?? {}, overriddenMax, otherReadings, shownReadings } });
    }
    if (entries.length > 0) host.apply(entries);
    return wanted;
  };
  const wanted = [...settle(new Map())];
  // ponytail: reads the statblock of every token missing a resource on each call; remember
  // statblocks with nothing to add if maps with hundreds of them load slowly.
  if (wanted.length > 0) settle(new Map(await Promise.all(wanted.map(async (path) => [path, await readStatblock(path)] as const))));
}
