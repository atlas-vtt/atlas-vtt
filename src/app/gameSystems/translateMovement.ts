import { movementName } from '../i18n/locales/en/movementName';
import { translateDefaultNames, type DefaultNameTranslation } from '../i18n/translateDefaultNames';
import type { MovementRules, MovementStep } from '../measure/movementRules';
import { BUILT_IN_SYSTEM_PRESETS } from './builtInPresets';

const NAME_KEYS = new Map<string, keyof typeof movementName>(
  (Object.keys(movementName) as Array<keyof typeof movementName>).map((key) => [movementName[key], key]),
);

/** Movement steps lack IDs. The built-in system and an exact shipped name identify a default.
 * A collection can keep a different speed, colour or multiplier without losing its translation.
 */
export function translateMovement(movement: MovementRules, presetId: string | undefined): DefaultNameTranslation<MovementStep> {
  const steps = BUILT_IN_SYSTEM_PRESETS.find((preset) => preset.id === presetId)?.rules.movement?.steps;
  return translateDefaultNames(movement.steps, ({ name }) => {
    if (!steps?.some((step) => step.name === name)) return undefined;
    const key = NAME_KEYS.get(name);
    return { name, ...(key && { key }) };
  });
}
