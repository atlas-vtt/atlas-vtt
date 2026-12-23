import type { EncounterTokenRef } from '../services/AssetService';
import { formatRange } from '../creatures/creatureValues';
import { refsRange } from './encounterQuantity';
import { t } from '../i18n';

/** "Encounter with 4 tokens", or a span where some are rolled ("2 – 8"): the description Atlas writes for an encounter's tokens. */
export function describeTokens(tokens: readonly EncounterTokenRef[]): string {
  const range = refsRange(tokens);
  return range.min === range.max
    ? t('encounter.description', { count: range.max })
    : t('encounter.descriptionRange', { count: range.max, range: formatRange(range) });
}

/** The description of an encounter whose tokens `before` became `after`: the one Atlas wrote for them follows them, one the GM wrote stays. */
export function descriptionAfter(description: string, before: readonly EncounterTokenRef[], after: readonly EncounterTokenRef[]): string {
  return description === describeTokens(before) ? describeTokens(after) : description;
}
