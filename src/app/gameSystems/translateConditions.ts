import { conditionName } from '../i18n/locales/en/conditionName';
import { translateDefaultNames, type DefaultNameTranslation } from '../i18n/translateDefaultNames';
import type { ConditionDefinition } from '../types/collectionSettingsTypes';
import { BUILT_IN_SYSTEM_PRESETS } from './builtInPresets';

const SHIPPED_CONDITIONS = new Map(
  BUILT_IN_SYSTEM_PRESETS.flatMap((preset) => preset.rules.conditions.map((condition) => [condition.id, condition] as const)),
);

const NAME_KEYS = new Map<string, keyof typeof conditionName>(
  (Object.keys(conditionName) as Array<keyof typeof conditionName>).map((key) => [conditionName[key], key]),
);

export function translateConditions(conditions: readonly ConditionDefinition[]): DefaultNameTranslation<ConditionDefinition> {
  return translateDefaultNames(conditions, (entry) => {
    const source = SHIPPED_CONDITIONS.get(entry.id);
    if (!source) return undefined;
    const key = NAME_KEYS.get(source.name);
    return { name: source.name, ...(key && { key }) };
  });
}
