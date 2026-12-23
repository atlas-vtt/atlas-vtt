/**
 * The values a campaign keeps of its player characters, one per character, resource and reading of
 * it (`resources/otherReadings.ts`): every number a character's tokens hold in `resources` (the
 * collection's resources and the statblock's further quantities). A value is found by its reading
 * alone, whichever rules apply. Keys are built and read here alone.
 */

import { isReading } from '../../resources/otherReadings';
import type { HeldValue, Reading } from '../../resources/resourceTypes';
import type { PartyKey } from '../../types/partyTypes';

export type { PartyKey, PartyValue, PartyValues } from '../../types/partyTypes';

/** What a party key names. */
export interface PartyKeyParts {
  readonly campaignId: string;
  readonly characterId: string;
  readonly resourceKey: string;
  readonly reading: Reading;
}

export function partyKey({ campaignId, characterId, resourceKey, reading }: PartyKeyParts): PartyKey {
  return JSON.stringify([campaignId, characterId, resourceKey, reading]);
}

/** What `key` names, or null for a key that is no party key. */
export function readPartyKey(key: string): PartyKeyParts | null {
  let parts: unknown;
  try {
    parts = JSON.parse(key);
  } catch {
    return null;
  }
  if (!Array.isArray(parts) || parts.length !== 4 || !parts.every((part) => typeof part === 'string')) return null;
  const [campaignId, characterId, resourceKey, reading] = parts as [string, string, string, string];
  return isReading(reading) ? { campaignId, characterId, resourceKey, reading } : null;
}

/** Whether two values are the same. */
export function samePartyValue(a: HeldValue | undefined, b: HeldValue | undefined): boolean {
  if (a === b) return true;
  return a !== undefined && b !== undefined && a.current === b.current && a.max === b.max && a.maxByHand === b.maxByHand;
}
