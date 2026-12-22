/**
 * The two sides of a value the campaign keeps of a player character, where its own system reads a
 * resource otherwise than the character's collection (`resources/otherReadings.ts`): the value is
 * the system's, `collection` the collection's. A token gives and takes the side its map plays by,
 * and only once it has turned to it; what changes one side is carried to the other.
 */
import { carriedValue, turned } from '../../resources/otherReadings';
import type { ResourceRules } from '../../resources/collectionResources';
import { readApart } from '../../resources/rulesFollowing';
import type { ResourceDirection } from '../../resources/resourceTypes';
import type { TokenEntity } from '../../types';
import type { CollectionSide, PartyValue } from './partyKeys';

/** One side of a value: what a token holds of it. */
export type HeldPartyValue = Pick<PartyValue, 'current' | 'max' | 'maxByHand'>;

const heldOf = ({ current, max, maxByHand }: HeldPartyValue): HeldPartyValue => ({ current, max, ...(maxByHand && { maxByHand }) });

/** The value a token holds of `key`, as the party keeps it; undefined when it holds none. */
export function tokenPartyValue(token: TokenEntity, key: string): HeldPartyValue | undefined {
  const value = token.resources?.[key];
  if (!value) return undefined;
  return heldOf({ ...value, ...(token.overriddenMax?.includes(key) && { maxByHand: true as const }) });
}

/** `value` with what turned `before` into `now` carried over. */
function follow(value: HeldPartyValue, counts: ResourceDirection, before: HeldPartyValue, now: HeldPartyValue, nowCounts: ResourceDirection): HeldPartyValue {
  return heldOf({ ...value, ...carriedValue(value, { direction: counts }, before, now, { direction: nowCounts }) });
}

/** The side of `value` that applies while the campaign's maps play by their collections' rules (`resting`), or by its system. */
export const shownSide = (value: PartyValue, resting: boolean): HeldPartyValue => heldOf(resting ? value.collection ?? value : value);

/** `known` after its shown side was set to `next`: the other side follows. */
export function withShownSide(known: PartyValue | undefined, next: HeldPartyValue, resting: boolean): PartyValue {
  const side = known?.collection;
  if (!known || !side) return heldOf(next);
  if (!resting) return { ...heldOf(next), collection: { ...side, ...follow(side, side.counts, known, next, side.campaignCounts) } };
  return { ...follow(known, side.campaignCounts, side, next, side.counts), collection: { counts: side.counts, campaignCounts: side.campaignCounts, ...heldOf(next) } };
}

/** What a pass asks of the rules the tokens of one map hold their resources by. */
export class PartyReadings {
  private readonly apart: ReturnType<typeof readApart>;

  constructor(private readonly rules: ResourceRules | null) {
    this.apart = rules ? readApart(rules) : new Map<never, never>();
  }

  private get resting(): boolean {
    return this.rules?.plays === 'collection';
  }

  /** Whether the token holds `key` by the rules that apply now. One that has not turned to them yet neither gives nor takes. */
  inStep(token: TokenEntity, key: string): boolean {
    if (!this.rules?.campaign) return true;
    if (!this.rules.known) return false;
    const away = token.otherReadings?.[key]?.away === true;
    return this.resting ? !away : away || !this.apart.has(key);
  }

  /** The side of `value` a token of this map takes; undefined where the campaign keeps none yet. */
  taken(value: PartyValue | undefined, key: string): HeldPartyValue | undefined {
    if (!value) return undefined;
    return this.resting && this.apart.has(key) ? value.collection : value;
  }

  /** What the campaign keeps of `key` once the token gives what it holds; undefined when it holds none. */
  given(token: TokenEntity, key: string, known: PartyValue | undefined): PartyValue | undefined {
    const now = tokenPartyValue(token, key);
    if (!now) return undefined;
    const apart = this.apart.get(key);
    if (!apart) return withShownSide(known, now, false);
    const other = tokenPartyValue(turned(token, key), key);
    const beside = token.otherReadings?.[key] && other;
    const counts = { counts: apart.collection.direction, campaignCounts: apart.campaign.direction };
    if (!this.resting) return beside ? { ...now, collection: { ...beside, ...counts } } : withShownSide(known, now, false);
    const side: CollectionSide = { ...now, ...counts };
    if (beside) return { ...beside, collection: side };
    return known?.collection ? withShownSide(known, now, true) : { ...heldOf(known ?? now), collection: side };
  }
}
