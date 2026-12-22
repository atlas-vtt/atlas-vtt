/**
 * The values a campaign keeps of its player characters, one per character, resource and reading of
 * it: every number a character's tokens hold in `resources` (the collection's resources and the
 * statblock's further quantities). Keys are built and read here alone.
 */

import { isReading, readHeldValue } from '../../resources/otherReadings';
import type { HeldValue, Reading } from '../../resources/resourceTypes';
import { isRecord } from '../../utils/guards';
import type { PartyKey, PartyValue } from '../../types/partyTypes';

export type { PartyKey, PartyValue, PartyValues } from '../../types/partyTypes';

/** What a party key names. */
export interface PartyKeyParts {
  readonly campaignId: string;
  readonly characterId: string;
  readonly resourceKey: string;
  /** Only for a value beside the campaign's own. */
  readonly reading?: Reading;
}

export function partyKey(campaignId: string, characterId: string, resourceKey: string, reading?: Reading): PartyKey {
  return JSON.stringify([campaignId, characterId, resourceKey, ...(reading ? [reading] : [])]);
}

/** What `key` names, or null for a key that is no party key. */
export function readPartyKey(key: string): PartyKeyParts | null {
  let parts: unknown;
  try {
    parts = JSON.parse(key);
  } catch {
    return null;
  }
  if (!Array.isArray(parts) || parts.length < 3 || parts.length > 4 || !parts.every((part) => typeof part === 'string')) return null;
  const [campaignId, characterId, resourceKey, reading] = parts as [string, string, string, string?];
  return { campaignId, characterId, resourceKey, ...(isReading(reading) && { reading }) };
}

/** Whether two values are the same. */
export function samePartyValue(a: HeldValue | undefined, b: HeldValue | undefined): boolean {
  if (a === b) return true;
  return a !== undefined && b !== undefined && a.current === b.current && a.max === b.max && a.maxByHand === b.maxByHand;
}

/** A value with a finite current and maximum, or null. */
export function readPartyValue(raw: unknown): PartyValue | null {
  const value = readHeldValue(raw);
  return value && { ...value, ...(isRecord(raw) && isReading(raw.reading) && { reading: raw.reading }) };
}
