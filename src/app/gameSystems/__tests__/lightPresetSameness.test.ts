import { describe, expect, it } from 'vitest';
import { BUILT_IN_SYSTEM_PRESETS } from '../builtInPresets';
import { sameLightPresets } from '../lightPresetRules';
import { parseLightPresets } from '../lightPresetValidation';
import { sameSystemRules } from '../systemRules';
import { emissionOf } from '../../lighting/lightPresetChoice';
import { sameEmission } from '../../lighting/lightPresets';
import type { LightPresetDefinition } from '../../types/lightPresetTypes';
import type { LightEmission } from '../../types/lightingTypes';

// Both fixtures name every field of their type, so a field added to the type fails to compile here until it is tested.
const PRESET: Required<LightPresetDefinition> = {
  id: 'bullseye', name: 'Bullseye lantern', unit: 'feet', bright: 60, dim: 120, color: '#ffd28a', animation: 'none',
  kind: 'lantern', sourceRadius: 1.5, intensity: 0.8, darkness: false, priority: 1, angle: 60, innerAngle: 20,
};
const OTHER_PRESET: Required<LightPresetDefinition> = {
  id: 'hooded', name: 'Hooded lantern', unit: 'meters', bright: 30, dim: 60, color: '#ff9a3c', animation: 'torch',
  kind: 'torch', sourceRadius: 2, intensity: 1.2, darkness: true, priority: 2, angle: 90, innerAngle: 40,
};

const EMISSION: Required<LightEmission> = {
  bright: 20, dim: 40, color: '#ffd28a', intensity: 0.8, animation: 'none', sourceRadius: 1.5, kind: 'lantern',
  darkness: false, priority: 1, angle: 60, innerAngle: 20, preset: 'bullseye',
};
const OTHER_EMISSION: Required<LightEmission> = {
  bright: 10, dim: 30, color: '#ff9a3c', intensity: 1.2, animation: 'torch', sourceRadius: 2, kind: 'torch',
  darkness: true, priority: 2, angle: 90, innerAngle: 40, preset: 'hooded',
};
/** What `sameEmission` leaves out by design: a light shines the same whatever it is called or made from. */
const NOT_SHINING: ReadonlySet<keyof LightEmission> = new Set(['kind', 'preset']);

const keysOf = <T extends object>(value: T): (keyof T)[] => Object.keys(value) as (keyof T)[];

describe('the sameness of light presets', () => {
  it('tells apart two presets that differ in any one field', () => {
    const alike = keysOf(PRESET).filter((field) => sameLightPresets([PRESET], [{ ...PRESET, [field]: OTHER_PRESET[field] }]));
    expect(alike).toEqual([]);
  });

  it('counts a collection whose only change is a preset\'s inner angle as edited, as the lights it places differ', () => {
    const lantern = { id: 'bullseye', name: 'Bullseye lantern', unit: 'feet', bright: 60, dim: 120, color: '#ffd28a', animation: 'none', kind: 'lantern', angle: 60 };
    const [plain] = parseLightPresets([lantern])!;
    const [cored] = parseLightPresets([{ ...lantern, innerAngle: 20 }])!;
    const rules = BUILT_IN_SYSTEM_PRESETS[0]!.rules;
    expect(sameEmission(emissionOf(plain!), emissionOf(cored!))).toBe(false);
    expect({
      samePresetLists: sameLightPresets([plain!], [cored!]),
      sameRules: sameSystemRules({ ...rules, lightPresets: [plain!] }, { ...rules, lightPresets: [cored!] }),
    }).toEqual({ samePresetLists: false, sameRules: false });
  });
});

describe('the sameness of lights', () => {
  it('tells apart two lights that differ in any field that changes how they shine, and only those', () => {
    const alike = keysOf(EMISSION).filter((field) => sameEmission(EMISSION, { ...EMISSION, [field]: OTHER_EMISSION[field] }));
    expect(alike.sort()).toEqual([...NOT_SHINING].sort());
  });
});
