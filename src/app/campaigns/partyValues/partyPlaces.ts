/**
 * Where the campaign keeps a player character's value of a resource. Each reading of it has a value
 * of its own (`resources/otherReadings.ts`): the campaign's own system's lies where every Atlas
 * looks and names its reading, those by other readings lie beside it under theirs. Nothing here
 * works one out from another.
 */
import { campaignReading, readingsOf, type ResourceRules } from '../../resources/collectionResources';
import type { HeldValue } from '../../resources/resourceTypes';
import { partyKey, type PartyKey, type PartyKeyParts, type PartyValue, type PartyValues } from './partyKeys';

/** The place of the value `parts` name by the reading that applies under `rules`; without rules a resource has one value. */
export function partyPlace({ campaignId, characterId, resourceKey }: PartyKeyParts, rules: ResourceRules | null, party: PartyValues): PartyKey {
  const own = partyKey(campaignId, characterId, resourceKey);
  const reading = rules && readingsOf(rules, resourceKey)?.shown;
  if (!reading) return own;
  const kept = party[own]?.reading ?? campaignReading(rules, resourceKey) ?? reading;
  return kept === reading ? own : partyKey(campaignId, characterId, resourceKey, reading);
}

/** `value` with its place, as the party keeps it: named by the reading that applies. */
export function placedValue(parts: PartyKeyParts, value: HeldValue, rules: ResourceRules | null, party: PartyValues): [PartyKey, PartyValue] {
  const reading = rules && readingsOf(rules, parts.resourceKey)?.shown;
  return [partyPlace(parts, rules, party), { ...value, ...(reading && { reading }) }];
}
