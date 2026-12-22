import { readingsOf, type ResourceRules } from '../../resources/collectionResources';
import { heldValue } from '../../resources/otherReadings';
import { clampValue } from '../../resources/resourceValues';
import type { Reading } from '../../resources/resourceTypes';
import type { TokenEntity } from '../../types';
import { readPartyKey, samePartyValue, type PartyKey, type PartyValue, type PartyValues } from './partyKeys';
import { partyPlace, placedValue } from './partyPlaces';

type Tokens = Readonly<Record<string, TokenEntity>>;

/** Which campaign's values a store follows, and which tokens are its player characters. */
export interface PartyContext {
  readonly campaignId: string;
  /** The library token id of the player character a token was placed from; null for any other token. */
  readonly characterOf: (token: TokenEntity) => string | null;
  /** What the map's tokens hold their resources by; without it every value stands for itself. */
  readonly resourceRules?: () => ResourceRules;
}

/** The part of a store's state the party is reconciled with. */
export interface PartyScene {
  readonly tokens: Tokens;
  readonly partyValues: PartyValues;
}

/** What a pass writes: tokens whose values change (whole), and party values that change. Empty when nothing does. */
export interface PartyWrite {
  readonly tokens: Readonly<Record<string, TokenEntity>>;
  readonly party: Readonly<Record<PartyKey, PartyValue>>;
}

/** A character's values by the reading that applies to the map, by resource key. */
type CharacterValues = Map<string, PartyValue>;

/** The campaign's values by the readings that apply to the map, by character. */
function indexOf(party: PartyValues, { campaignId }: PartyContext, rules: ResourceRules | null): Map<string, CharacterValues> {
  const characters = new Map<string, CharacterValues>();
  for (const [key, value] of Object.entries(party)) {
    const parts = readPartyKey(key);
    if (parts?.campaignId !== campaignId || partyPlace(parts, rules, party) !== key) continue;
    let values = characters.get(parts.characterId);
    if (!values) characters.set(parts.characterId, (values = new Map<string, PartyValue>()));
    values.set(parts.resourceKey, value);
  }
  return characters;
}

/** By which reading the token shows `key`: its map's collection's unless it says otherwise. */
const shownBy = (token: TokenEntity, key: string, rules: ResourceRules | null): Reading | undefined =>
  token.shownReadings?.[key]?.shown ?? (rules ? readingsOf(rules, key)?.home : undefined);

/** Whether the token shows `key` by the reading that applies. One that does not yet neither gives to the party nor takes from it. */
function inStep(token: TokenEntity, key: string, rules: ResourceRules | null): boolean {
  if (!rules) return true;
  return (rules.known || !rules.campaign) && shownBy(token, key, rules) === readingsOf(rules, key)?.shown;
}

/**
 * The token with the party's `values`: the current value, and the maximum where it was set by
 * hand (else the token keeps its own, which its statblock gives it, and takes the party's only
 * for a value it holds none of). The same token when nothing changes.
 */
export function withPartyValues(token: TokenEntity, values: Iterable<[string, PartyValue]>): TokenEntity {
  let resources = token.resources;
  const overridden = new Set(token.overriddenMax ?? []);
  let overrideChanged = false;
  for (const [key, value] of values) {
    const own = resources?.[key];
    const next = clampValue({ current: value.current, max: value.maxByHand === true || !own ? value.max : own.max });
    if (!own || own.current !== next.current || own.max !== next.max) resources = { ...resources, [key]: next };
    if ((value.maxByHand === true) !== overridden.has(key)) {
      overrideChanged = true;
      if (value.maxByHand === true) overridden.add(key);
      else overridden.delete(key);
    }
  }
  if (resources === token.resources && !overrideChanged) return token;
  const next: TokenEntity = { ...token, ...(resources && { resources }) };
  if (overrideChanged) {
    if (overridden.size > 0) next.overriddenMax = [...overridden];
    else delete next.overriddenMax;
  }
  return next;
}

/** Collects a pass's writes against the scene it started from, by the rules of its map. */
class PassWrites {
  readonly tokens: Record<string, TokenEntity> = {};
  readonly party: Record<PartyKey, PartyValue> = {};

  private index: Map<string, CharacterValues> | null = null;
  private mapRules: ResourceRules | null | undefined;

  constructor(private readonly scene: PartyScene, private readonly context: PartyContext) {}

  /** Read only when a value moves, as `values` are: a drag frame reads none. */
  get rules(): ResourceRules | null {
    if (this.mapRules === undefined) this.mapRules = this.context.resourceRules?.() ?? null;
    return this.mapRules;
  }

  /** What the campaign keeps of the character now, with what this pass gave it. */
  values(characterId: string): CharacterValues {
    this.index ??= indexOf(this.scene.partyValues, this.context, this.rules);
    let values = this.index.get(characterId);
    if (!values) this.index.set(characterId, (values = new Map<string, PartyValue>()));
    return values;
  }

  token(id: string): TokenEntity | undefined {
    return this.tokens[id] ?? this.scene.tokens[id];
  }

  /** The party takes what the token shows of `resourceKey`, by the reading that applies. */
  give(characterId: string, token: TokenEntity, resourceKey: string): void {
    const value = heldValue(token, resourceKey);
    if (!value) return;
    this.values(characterId).set(resourceKey, value);
    const party = { ...this.scene.partyValues, ...this.party };
    const [key, placed] = placedValue({ campaignId: this.context.campaignId, characterId, resourceKey }, value, this.rules, party);
    if (!samePartyValue(party[key], placed)) this.party[key] = placed;
  }

  /** The token takes the character's values of `keys`, all without them. */
  take(id: string, characterId: string, keys?: ReadonlySet<string>): void {
    const token = this.token(id);
    if (!token) return;
    const values = [...this.values(characterId)].filter(([key]) => (!keys || keys.has(key)) && inStep(token, key, this.rules));
    const next = withPartyValues(token, values);
    if (next !== token) this.tokens[id] = next;
  }

  result(): PartyWrite {
    return { tokens: this.tokens, party: this.party };
  }
}

/** The player characters' tokens, in the store's order, with the character each stands for. */
function characterTokens(tokens: Tokens, context: PartyContext): [string, string][] {
  return Object.entries(tokens).flatMap(([id, token]): [string, string][] => {
    const characterId = context.characterOf(token);
    return characterId === null ? [] : [[id, characterId]];
  });
}

/** Gives the party every value `token` holds, of `keys`, that its character's values lack. */
function adopt(writes: PassWrites, characterId: string, token: TokenEntity, keys = Object.keys(token.resources ?? {})): void {
  for (const key of keys) if (!writes.values(characterId).has(key) && inStep(token, key, writes.rules)) writes.give(characterId, token, key);
}

/**
 * Every player character's token takes its character's values. With `adoptMissing` (a scene
 * loaded, a campaign that starts to keep values), what a token holds that the party lacks is
 * adopted first, from the first token that holds it, so the numbers the GM had stay.
 */
export function settleTokens(scene: PartyScene, context: PartyContext, adoptMissing: boolean): PartyWrite {
  const writes = new PassWrites(scene, context);
  const placed = characterTokens(scene.tokens, context);
  if (adoptMissing) for (const [id, characterId] of placed) adopt(writes, characterId, scene.tokens[id]!);
  for (const [id, characterId] of placed) writes.take(id, characterId);
  return writes.result();
}

/**
 * The keys whose value, whether its maximum was set by hand, or the reading it is shown by differ
 * between two states of a token; keys it no longer holds are left out.
 */
function editedKeys(before: TokenEntity, after: TokenEntity): string[] {
  if (before.resources === after.resources && before.overriddenMax === after.overriddenMax && before.shownReadings === after.shownReadings) return [];
  const held = Object.keys(after.resources ?? {});
  return held.filter((key) => !sameShown(before, after, key) || !samePartyValue(heldValue(before, key), heldValue(after, key)));
}

const sameShown = (a: TokenEntity, b: TokenEntity, key: string): boolean => a.shownReadings?.[key]?.shown === b.shownReadings?.[key]?.shown;

/** Per character, the keys whose party value changed between two states of the party. */
function changedValues(before: PartyValues, after: PartyValues, campaignId: string): Map<string, Set<string>> {
  const changed = new Map<string, Set<string>>();
  if (before === after) return changed;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (samePartyValue(before[key], after[key])) continue;
    const parts = readPartyKey(key);
    if (parts?.campaignId !== campaignId) continue;
    let keys = changed.get(parts.characterId);
    if (!keys) changed.set(parts.characterId, (keys = new Set<string>()));
    keys.add(parts.resourceKey);
  }
  return changed;
}

/**
 * What a write that was no undo or redo asks of the party: a player character's token the write
 * edited gives its edited values to the party and to its character's other tokens; a token new to
 * the scene adopts into the party what it lacks and takes the rest; values that reached the party
 * from elsewhere (another view, another device) reach the character's tokens. A token that turned to
 * another reading edited nothing by it: it adopts and takes as a new one does.
 */
export function followWrite(before: PartyScene, after: PartyScene, context: PartyContext): PartyWrite {
  const writes = new PassWrites(after, context);
  const toTake = changedValues(before.partyValues, after.partyValues, context.campaignId);
  const fresh = new Set<string>();
  const taking = (characterId: string): Set<string> => {
    let keys = toTake.get(characterId);
    if (!keys) toTake.set(characterId, (keys = new Set<string>()));
    return keys;
  };

  // Only tokens the write replaced can have been edited or added: a drag frame looks at one.
  if (before.tokens !== after.tokens) {
    for (const [id, token] of Object.entries(after.tokens)) {
      const previous = before.tokens[id];
      if (previous === token) continue;
      const characterId = context.characterOf(token);
      if (characterId === null) continue;
      if (!previous || context.characterOf(previous) !== characterId) {
        adopt(writes, characterId, token);
        fresh.add(id);
        continue;
      }
      for (const key of editedKeys(previous, token)) {
        if (!sameShown(previous, token, key)) adopt(writes, characterId, token, [key]);
        else if (inStep(token, key, writes.rules)) writes.give(characterId, token, key);
        taking(characterId).add(key);
      }
    }
  }
  if (toTake.size === 0 && fresh.size === 0) return writes.result();

  for (const [id, characterId] of characterTokens(after.tokens, context)) {
    const keys = toTake.get(characterId);
    if (fresh.has(id)) writes.take(id, characterId);
    else if (keys) writes.take(id, characterId, keys);
  }
  return writes.result();
}

/** Whether a pass writes nothing. */
export const isEmptyWrite = (write: PartyWrite): boolean => Object.keys(write.tokens).length === 0 && Object.keys(write.party).length === 0;
