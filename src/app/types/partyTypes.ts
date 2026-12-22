import type { ResourceDirection } from '../resources/resourceTypes';

/** A player character's value as its campaign keeps it: as a token holds it, and whether its maximum was set by hand. */
export interface PartyValue {
  readonly current: number;
  readonly max: number;
  /** The maximum was set by hand (`overriddenMax`); without it each token's statblock decides its own. */
  readonly maxByHand?: true;
  /** The same by the rules of the character's collection, where the campaign's own system reads the resource otherwise. */
  readonly collection?: CollectionSide;
}

/** A value by the collection's rules, and which way it and the campaign's count (`campaigns/partyValues/partyReadings.ts`). */
export interface CollectionSide {
  readonly current: number;
  readonly max: number;
  readonly maxByHand?: true;
  readonly counts: ResourceDirection;
  readonly campaignCounts: ResourceDirection;
}

/** `JSON.stringify([campaignId, characterId, resourceKey])`, built and read only by `campaigns/partyValues/partyKeys.ts`. */
export type PartyKey = string;

/** The played campaign's values of its player characters, one per character and resource. */
export type PartyValues = Readonly<Record<PartyKey, PartyValue>>;
