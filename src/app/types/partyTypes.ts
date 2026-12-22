import type { HeldValue, Reading } from '../resources/resourceTypes';

/**
 * A player character's value as its campaign keeps it: as a token holds it, and whether its maximum
 * was set by hand (`overriddenMax`; without it each token's statblock decides its own).
 */
export interface PartyValue extends Readonly<HeldValue> {
  /**
   * How it reads its resource (`resources/otherReadings.ts`). Without one it is by the campaign's own
   * system, or by whatever its maps play by where it has none: an Atlas before 0.25 names none.
   */
  readonly reading?: Reading;
}

/**
 * `JSON.stringify([campaignId, characterId, resourceKey])`, with the reading as a fourth part for a
 * value beside the campaign's own; built and read only by `campaigns/partyValues/partyKeys.ts`.
 */
export type PartyKey = string;

/** The played campaign's values of its player characters, one per character and resource. */
export type PartyValues = Readonly<Record<PartyKey, PartyValue>>;
