/**
 * One token following the rules its map plays by: it shows what it holds by their reading of each
 * resource (`otherReadings.ts`), and starts what it never held by it from its statblock
 * (`followedToken`, pure; `followStatblockResources` reads the statblocks it wants).
 */
import { shownFieldsOf } from '../statblocks/model/resolvedTypes';
import { playedResources, readingOf, readingsOf, type ResourceRules } from './collectionResources';
import { heldValue, readingParts, turned } from './otherReadings';
import { isSpent, spentValue, startingValue } from './resourceValues';
import { restartAtStart, syncedResources, type StatblockFields } from './statblockResourceSync';
import type { HeldValue, Reading, ResourceDefinition, ResourceHolder } from './resourceTypes';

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

/**
 * What a token starts with by a reading it holds nothing by: what its statblock gives, full, or
 * spent where it is spent by the reading it comes from (`held` by `from`). A statblock that says
 * nothing of the resource leaves its maximum as it is.
 */
function started(definition: ResourceDefinition, statblock: StatblockFields | null, held: HeldValue | undefined, from: Reading): HeldValue | undefined {
  const { key } = definition;
  const kept = held && startingValue(definition, held.max);
  const start = syncedResources({ ...(kept && { resources: { [key]: kept } }) }, statblock ? shownFieldsOf(statblock) : {}, [definition], statblock?.meanings, statblock?.emptyFields, (_definition, _held, fresh) => fresh)[key];
  if (!start || !held) return start;
  return { ...(isSpent(readingParts(from), held) ? spentValue(definition, start.max) : start), ...(start === kept && held.maxByHand && { maxByHand: true as const }) };
}

/**
 * `token` by `rules`. `before` is how its collection read its resources when the token last
 * followed. `statblock` is undefined while it was not read, null where there is none to read;
 * without it the token does what it can and says it wants it.
 */
export function followedToken<T extends LinkedToken>(token: T, rules: ResourceRules, before: CollectionReadings, statblock: StatblockFields | null | undefined): Followed<T> {
  // What the map's own collection reads is not known: nothing can be put aside or started without a guess
  if (!rules.known && rules.campaign) return { token, wantsStatblock: false };
  const linked = Boolean(token.statblockPath);
  const applying = new Map(playedResources(rules).map((definition) => [definition.key, definition]));
  let next = token;
  let wantsStatblock = false;
  for (const key of new Set([...applying.keys(), ...rules.collection.map((each) => each.key), ...Object.keys(token.shownReadings ?? {})])) {
    const mark = token.shownReadings?.[key];
    const definition = applying.get(key) ?? rules.collection.find((each) => each.key === key);
    const { home, shown: to } = readingsOf(rules, key) ?? { home: mark!.home, shown: mark!.home };
    const from = mark?.shown ?? before.get(key) ?? home;
    const held = heldValue(next, key);
    if (from !== to && !mark && to === home) {
      // The collection itself reads another field now: a correction of the one value it has, not another rule set
      if (!held || !linked || held.maxByHand || !definition) continue;
      wantsStatblock ||= statblock === undefined;
      const value = statblock && syncedResources(next, shownFieldsOf(statblock), [definition], statblock.meanings, statblock.emptyFields, restartAtStart)[key];
      if (statblock && value !== next.resources?.[key]) next = turned({ ...next, resources: { ...next.resources, [key]: value } }, key, home, home, home);
      continue;
    }
    const known = from === to ? held : next.otherReadings?.[key]?.[to];
    let start: HeldValue | undefined;
    if (!known && definition) {
      if (linked && statblock === undefined) {
        wantsStatblock = true;
        continue;
      }
      start = started(definition, statblock ?? null, from === to ? undefined : held, from);
    }
    if (start || from !== to || mark?.home !== (home === to ? undefined : home)) next = turned(next, key, from, to, home, start);
  }
  return { token: next, wantsStatblock };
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
  before: CollectionReadings,
  readStatblock: (path: string) => Promise<StatblockFields | null>,
): Promise<void> {
  const settle = (statblocks: ReadonlyMap<string, StatblockFields | null>): Set<string> => {
    const now = rules();
    const wanted = new Set<string>();
    const entries: Parameters<ResourceTokens['apply']>[0] = [];
    for (const [id, token] of Object.entries(host.tokens())) {
      const followed = followedToken(token, now, before, token.statblockPath ? statblocks.get(token.statblockPath) : null);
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
