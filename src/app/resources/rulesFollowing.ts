/**
 * One token following the rules its map plays by: it turns to what it holds by them
 * (`otherReadings.ts`), starts what it holds none of, and reads a resource again whose statblock
 * field changed (`followedToken`, pure; `followStatblockResources` reads the statblocks it wants).
 */
import { shownFieldsOf } from '../statblocks/model/resolvedTypes';
import { NO_MEANINGS } from '../statblocks/resolve/fieldMeanings';
import type { ResourceRules } from './collectionResources';
import { readingOf, sameReading, turned, withReading } from './otherReadings';
import { startingValue, withCurrent } from './resourceValues';
import { restartAtStart, syncedResources, type StatblockFields } from './statblockResourceSync';
import type { OtherReading, ResourceDefinition, ResourceHolder, ResourceValue } from './resourceTypes';
import { statblockResourceValue } from './statblockResourceValues';

export interface LinkedToken extends ResourceHolder {
  statblockPath?: string | undefined;
}

export interface Followed<T> {
  token: T;
  /** The token's statblock has to be read before it holds everything by the rules. */
  wantsStatblock: boolean;
}

const byKey = (definitions: readonly ResourceDefinition[]): Map<string, ResourceDefinition> => new Map(definitions.map((each) => [each.key, each]));

/** The resources both rules track but read otherwise, by key: a token holds one value for each. */
export function readApart({ collection, campaign, known }: ResourceRules): Map<string, { collection: ResourceDefinition; campaign: ResourceDefinition }> {
  const own = known ? byKey(collection) : new Map<string, ResourceDefinition>();
  return new Map((campaign ?? []).flatMap((definition): [string, { collection: ResourceDefinition; campaign: ResourceDefinition }][] => {
    const other = own.get(definition.key);
    return other && !sameReading(other, definition) ? [[definition.key, { collection: other, campaign: definition }]] : [];
  }));
}

/** What a token holding `held` by `from` holds by `to`, which it takes up for the first time; undefined for none. */
function takenUp(held: ResourceValue | undefined, from: ResourceDefinition, to: ResourceDefinition, statblock: StatblockFields | null): ResourceValue | undefined {
  const fields = statblock ? shownFieldsOf(statblock) : {};
  const meanings = statblock?.meanings ?? NO_MEANINGS;
  const opposite = from.direction !== to.direction && from.direction !== 'static' && to.direction !== 'static';
  const read = statblockResourceValue(fields, to, meanings);
  if (!read) {
    const kept = held && opposite ? withCurrent(held, held.max - held.current) : held;
    return syncedResources({ ...(kept && { resources: { [to.key]: kept } }) }, fields, [to], meanings, statblock?.emptyFields)[to.key];
  }
  if (!held || from.direction === 'static' || to.direction === 'static') return read;
  if (held.current === startingValue(from, held.max).current) return read;
  return withCurrent(read, opposite ? held.max - held.current : held.current);
}

/**
 * `token` by `rules`. `refielded` names the resources whose definition reads another statblock
 * field than when the token last followed. `statblock` is undefined while it was not read, null
 * where there is none to read; without it the token does what it can and says it wants it.
 */
export function followedToken<T extends LinkedToken>(token: T, rules: ResourceRules, refielded: ReadonlySet<string>, statblock: StatblockFields | null | undefined): Followed<T> {
  // What the map's own collection reads is not known: nothing can be turned or started without a guess
  if (!rules.known && rules.campaign) return { token, wantsStatblock: false };
  const linked = Boolean(token.statblockPath);
  const read = statblock !== undefined || !linked;
  const playing = rules.plays === 'campaign' ? rules.campaign ?? [] : [];
  const apart = rules.plays === 'campaign' ? readApart(rules) : new Map<never, never>();
  let next = token;
  let wantsStatblock = false;
  const other = (key: string): OtherReading | undefined => next.otherReadings?.[key];

  if (rules.known) {
    for (const [key, held] of Object.entries(token.otherReadings ?? {})) {
      const campaign = apart.get(key)?.campaign;
      if (held.away && !(campaign && sameReading(campaign, held.here) && !(held.unread && statblock))) next = turned(next, key);
    }
  }

  /** Starts `definition` where the token holds none of it, and reads it again where its field changed. */
  const follow = (definition: ResourceDefinition): void => {
    const { key } = definition;
    const beside = other(key);
    const held = next.resources?.[key];
    const byHand = next.overriddenMax?.includes(key) === true;
    const stale = held !== undefined && !beside?.away && (refielded.has(key) || (rules.known && beside !== undefined && !sameReading(beside.here, readingOf(definition))));
    if (!linked || (held && !stale)) return;
    if (!statblock) {
      wantsStatblock ||= !read && !(held && byHand);
      return;
    }
    const fields = shownFieldsOf(statblock);
    const value = !held ? statblockResourceValue(fields, definition, statblock.meanings) ?? undefined
      : byHand ? held
        : syncedResources(next, fields, [definition], statblock.meanings, statblock.emptyFields, restartAtStart)[key];
    if (value === held && !(beside && stale)) return;
    next = withReading(next, key, value, byHand, beside && { ...beside, here: beside.away ? beside.here : readingOf(definition), ...(value && { beside: value }) });
  };

  const own = new Set(rules.collection.map(({ key }) => key));
  for (const definition of rules.collection) if (!other(definition.key)?.away) follow(definition);
  for (const definition of playing) if (!own.has(definition.key)) follow(definition);

  for (const [key, { collection, campaign }] of apart) {
    const beside = other(key);
    if (beside && !beside.away && sameReading(beside.there, readingOf(campaign)) && !beside.unread) next = turned(next, key);
    else if (!beside?.away) {
      if (!read) {
        wantsStatblock = true;
        continue;
      }
      const held = next.resources?.[key];
      const byHand = next.overriddenMax?.includes(key) === true;
      const value = byHand ? held : takenUp(held, collection, campaign, statblock ?? null);
      next = turned(withReading(next, key, held, byHand, {
        here: readingOf(collection),
        there: readingOf(campaign),
        ...(value && { value }),
        ...(byHand && { byHand: true as const }),
        ...(held && { beside: held }),
        ...(linked && !statblock && { unread: true as const }),
      }), key);
    }
    wantsStatblock ||= !read && other(key)?.unread === true;
    follow(campaign);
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
  refielded: readonly ResourceDefinition[],
  readStatblock: (path: string) => Promise<StatblockFields | null>,
): Promise<void> {
  const changed = new Set(refielded.map(({ key }) => key));
  const settle = (statblocks: ReadonlyMap<string, StatblockFields | null>): Set<string> => {
    const now = rules();
    const wanted = new Set<string>();
    const entries: Parameters<ResourceTokens['apply']>[0] = [];
    for (const [id, token] of Object.entries(host.tokens())) {
      const followed = followedToken(token, now, changed, token.statblockPath ? statblocks.get(token.statblockPath) : null);
      if (followed.wantsStatblock && token.statblockPath) wanted.add(token.statblockPath);
      const { resources, overriddenMax, otherReadings } = followed.token;
      if (followed.token !== token) entries.push({ id, changes: { resources: resources ?? {}, overriddenMax, otherReadings } });
    }
    if (entries.length > 0) host.apply(entries);
    return wanted;
  };
  const wanted = [...settle(new Map())];
  // ponytail: reads the statblock of every token missing a resource on each call; remember
  // statblocks with nothing to add if maps with hundreds of them load slowly.
  if (wanted.length > 0) settle(new Map(await Promise.all(wanted.map(async (path) => [path, await readStatblock(path)] as const))));
}
