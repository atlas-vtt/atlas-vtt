import type { ModifierSources } from '../gameSystems/initiativeModifierSources';
import { t } from '../i18n';
import { normalizedKey } from '../resources/resourceFields';
import type { ModifierStatblock } from './modifierFields';

/** Whether a roll named `name` is one for initiative by its name alone, in the GM's language or in English. */
export function namesInitiative(name: string): boolean {
  const key = normalizedKey(name);
  return key === normalizedKey('initiative') || key === normalizedKey(t('initiative.total'));
}

/**
 * Whether a roll named `name` rolls the value `statblock` keeps for initiative: the field the map's rules
 * name (`ModifierSources.modifier`) or the one its template means as initiative, by its key or its label.
 * The rules' fallback is no such value: a Dexterity roll is a check like any other.
 */
export function rollsInitiativeOf(name: string, statblock: Pick<ModifierStatblock, 'meanings' | 'labels'>, sources: ModifierSources): boolean {
  const key = normalizedKey(name);
  const fields = [sources.modifier?.field, statblock.meanings?.initiative].filter((field) => field !== undefined);
  const labelled = statblock.labels?.[key]?.path;
  return fields.some((field) => normalizedKey(field) === key || (labelled !== undefined && normalizedKey(labelled) === normalizedKey(field)));
}
