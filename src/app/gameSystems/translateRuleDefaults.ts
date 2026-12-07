import type { RulesSettings } from './mapRules';
import { collectionMovementRules } from './movementRules';
import { BUILT_IN_SYSTEM_PRESETS } from './builtInPresets';
import { translateConditions } from './translateConditions';
import { translateMovement } from './translateMovement';

/** The registered One-shot fields of a saved rules scope. Only changed fields are written. */
export function translateRuleDefaults(settings: RulesSettings): {
  changes: Partial<RulesSettings>;
  found: number;
  translated: number;
} {
  const conditions = translateConditions(settings.conditions);
  const movement = collectionMovementRules(settings, BUILT_IN_SYSTEM_PRESETS);
  const steps = translateMovement(movement, settings.systemPresetId);
  return {
    changes: {
      ...(conditions.translated > 0 && { conditions: conditions.entries }),
      ...(steps.translated > 0 && { movement: { ...movement, steps: steps.entries } }),
    },
    found: conditions.found + steps.found,
    translated: conditions.translated + steps.translated,
  };
}
