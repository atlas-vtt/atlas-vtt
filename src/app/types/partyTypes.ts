import type { HeldValue } from '../resources/resourceTypes';

/**
 * A player character's value as its campaign keeps it: as a token holds it, and whether its maximum
 * was set by hand (`overriddenMax`; without it each token's statblock decides its own).
 */
export type PartyValue = Readonly<HeldValue>;

/**
 * `JSON.stringify([campaignId, characterId, resourceKey, reading])`; built and read only by
 * `campaigns/partyValues/partyKeys.ts`.
 */
export type PartyKey = string;

/** The played campaign's values of its player characters, one per character, resource and reading of it. */
export type PartyValues = Readonly<Record<PartyKey, PartyValue>>;
