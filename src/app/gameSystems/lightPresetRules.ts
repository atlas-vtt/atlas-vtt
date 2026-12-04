/** Reading light presets: which ones a collection has, and comparing two lists. */

import type { LightPresetDefinition } from '../types/lightPresetTypes';
import type { SystemPreset } from '../types/systemPresetTypes';
import { GENERIC_LIGHT_PRESETS } from './lightPresets/generic';

/**
 * The lights offered in a collection: its own, else those of the preset it was set from, else
 * the generic ones (no game system, or one whose rules name no lights). An empty list counts
 * as none, so there is always a light to place.
 */
export function collectionLightPresets(
  settings: { lightPresets?: readonly LightPresetDefinition[] | undefined; systemPresetId?: string | undefined },
  presets: readonly SystemPreset[],
): readonly LightPresetDefinition[] {
  const own = settings.lightPresets?.length ? settings.lightPresets : undefined;
  const ofPreset = presets.find((preset) => preset.id === settings.systemPresetId)?.rules.lightPresets;
  return own ?? (ofPreset?.length ? ofPreset : GENERIC_LIGHT_PRESETS);
}

type FieldSameness<T> = { readonly [K in keyof T]-?: (a: T, b: T) => boolean };

/** How each field of two presets is compared; keyed by every field, so a new one cannot be left out. */
const SAME_PRESET_FIELD: FieldSameness<LightPresetDefinition> = {
  id: (a, b) => a.id === b.id,
  name: (a, b) => a.name === b.name,
  unit: (a, b) => a.unit === b.unit,
  bright: (a, b) => a.bright === b.bright,
  dim: (a, b) => a.dim === b.dim,
  color: (a, b) => a.color.toLowerCase() === b.color.toLowerCase(),
  animation: (a, b) => a.animation === b.animation,
  kind: (a, b) => a.kind === b.kind,
  sourceRadius: (a, b) => a.sourceRadius === b.sourceRadius,
  intensity: (a, b) => (a.intensity ?? 1) === (b.intensity ?? 1),
  darkness: (a, b) => !!a.darkness === !!b.darkness,
  priority: (a, b) => (a.priority ?? 0) === (b.priority ?? 0),
  angle: (a, b) => a.angle === b.angle,
  innerAngle: (a, b) => a.innerAngle === b.innerAngle,
};

const SAMENESS = Object.values(SAME_PRESET_FIELD);

function sameLightPreset(a: LightPresetDefinition, b: LightPresetDefinition): boolean {
  return SAMENESS.every((same) => same(a, b));
}

/** Whether two lists offer the same lights, ids included since lights record them; none is the generic set. */
export function sameLightPresets(a: readonly LightPresetDefinition[] | undefined, b: readonly LightPresetDefinition[] | undefined): boolean {
  const left = a ?? GENERIC_LIGHT_PRESETS;
  const right = b ?? GENERIC_LIGHT_PRESETS;
  return left.length === right.length && left.every((light, i) => sameLightPreset(light, right[i]!));
}
