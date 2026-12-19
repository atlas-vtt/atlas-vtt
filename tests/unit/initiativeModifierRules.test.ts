import { describe, expect, it } from 'vitest';
import { BUILT_IN_SYSTEM_PRESETS } from '../../src/app/gameSystems/builtInPresets';
import {
  collectionInitiativeRules, parseInitiativeRules, sameInitiativeRules, savedInitiativeRules,
} from '../../src/app/gameSystems/initiativeRules';
import { isSameAsTyped } from '../../src/app/gameSystems/rulesView';
import { parseUserPreset } from '../../src/app/gameSystems/presetValidation';
import { sameSystemRules } from '../../src/app/gameSystems/systemRules';
import { statblockInitiativeModifier } from '../../src/app/initiative/initiativeModifier';
import { labelsOf } from '../../src/app/initiative/modifierFields';
import { BUILT_IN_TEMPLATES } from '../../src/app/statblocks/presets';
import { meaningsOf } from '../../src/app/statblocks/resolve/fieldMeanings';
import type { InitiativeRules } from '../../src/app/types/initiativeRulesTypes';

const D20: InitiativeRules = { mode: 'turn-order', roll: '1d20', firstSide: 'players' };
const preset = (name: string): (typeof BUILT_IN_SYSTEM_PRESETS)[number] => BUILT_IN_SYSTEM_PRESETS.find((p) => p.name === name)!;
const templateOf = (id: string) => BUILT_IN_TEMPLATES.find((t) => t.id === id)!.template;

describe('where the initiative modifier is read from', () => {
  it('is read trimmed, with the ability score switch only where it is on; a blank or no field is none', () => {
    expect(parseInitiativeRules({ ...D20, modifier: { field: ' combat.init ' } })).toEqual({ ...D20, modifier: { field: 'combat.init' } });
    expect(parseInitiativeRules({ ...D20, modifier: { field: 'stats.1', abilityScore: true } }))
      .toEqual({ ...D20, modifier: { field: 'stats.1', abilityScore: true } });
    expect(parseInitiativeRules({ ...D20, modifier: { field: 'dex', abilityScore: 'yes' } })).toEqual({ ...D20, modifier: { field: 'dex' } });
    expect(parseInitiativeRules({ ...D20, modifier: { field: '  ' } })).toEqual(D20);
    expect(parseInitiativeRules({ ...D20, modifier: 'initiative' })).toEqual(D20);
    expect(parseInitiativeRules({ ...D20, modifierFallback: { field: 'stats.1', abilityScore: true } }))
      .toEqual({ ...D20, modifierFallback: { field: 'stats.1', abilityScore: true } });
  });

  it('round-trips through saving: stored trimmed, a blank field not stored at all', () => {
    const saved = savedInitiativeRules({ ...D20, modifier: { field: ' dex ', abilityScore: true }, modifierFallback: { field: 'x' } });
    expect(saved).toEqual({ ...D20, modifier: { field: 'dex', abilityScore: true }, modifierFallback: { field: 'x' } });
    expect(parseInitiativeRules(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(savedInitiativeRules({ ...D20, modifier: { field: '' } })).not.toHaveProperty('modifier');
  });

  it('makes rules differ by field, by the ability score switch and by the fallback', () => {
    expect(sameInitiativeRules(D20, { ...D20, modifier: { field: 'initiative' } })).toBe(false);
    expect(sameInitiativeRules({ ...D20, modifier: { field: 'init ' } }, { ...D20, modifier: { field: 'init' } })).toBe(true);
    expect(sameInitiativeRules({ ...D20, modifier: { field: 'dex' } }, { ...D20, modifier: { field: 'dex', abilityScore: true } })).toBe(false);
    expect(sameInitiativeRules(D20, { ...D20, modifierFallback: { field: 'stats.1' } })).toBe(false);
    expect(sameInitiativeRules(D20, { ...D20, modifier: { field: '' } })).toBe(true);
    expect(isSameAsTyped({ ...D20, modifier: { field: 'init' } }, D20)).toBe(false);
    expect(isSameAsTyped({ ...D20, modifier: { field: 'dex', abilityScore: true } }, { ...D20, modifier: { field: 'dex' } })).toBe(false);
    expect(isSameAsTyped({ ...D20, modifier: { field: 'init' } }, { ...D20, modifier: { field: 'init' } })).toBe(true);
  });

  it('is kept by a user preset', () => {
    const initiative: InitiativeRules = { ...D20, modifier: { field: 'dex', abilityScore: true }, modifierFallback: { field: 'init' } };
    const parsed = parseUserPreset({ id: 'p', name: 'Home', builtIn: false, rules: { ...preset('D&D 5e').rules, initiative } });
    expect(parsed?.rules.initiative).toEqual(initiative);
  });

  it('is Initiative, else DEX read as an ability score, in D&D 5e', () => {
    const rules = collectionInitiativeRules({ systemPresetId: preset('D&D 5e').id }, BUILT_IN_SYSTEM_PRESETS);
    expect(rules.modifier).toEqual({ field: 'initiative' });
    expect(rules.modifierFallback).toEqual({ field: 'stats.1', abilityScore: true });
    // The templates of its roles keep both there: Initiative, and DEX in the second slot of the abilities
    for (const role of preset('D&D 5e').rules.statblockRoles ?? []) {
      const template = templateOf(role.templateId);
      expect(template.fields.find((f) => f.key === 'initiative')?.meaning).toBe('initiative');
      const abilities = template.fields.find((f) => f.key === 'stats');
      expect(abilities?.type === 'scores' && abilities.slots?.[1]).toMatch(/^dex$/i);
    }
  });

  it('is Initiative in Pathfinder 2e, else what its templates mean as initiative: Perception, a complex hazard\'s Stealth', () => {
    const system = preset('Pathfinder 2e');
    const rules = collectionInitiativeRules({ systemPresetId: system.id }, BUILT_IN_SYSTEM_PRESETS);
    expect(rules.modifier).toEqual({ field: 'initiative' });
    const modifierOf = (templateId: string, fields: Record<string, unknown>): number | null => {
      const template = templateOf(templateId);
      return statblockInitiativeModifier({ fields, meanings: meaningsOf(template.fields), labels: labelsOf(template.fields) }, rules);
    };
    expect(system.rules.statblockRoles?.map((role) => role.templateId)).toEqual(['builtin:pf2e-creature', 'builtin:pf2e-hazard']);
    expect(modifierOf('builtin:pf2e-creature', { perception: 12, senses: 'darkvision' })).toBe(12);
    expect(modifierOf('builtin:pf2e-creature', { perception: '+5' })).toBe(5);
    // A statblock that kept an Initiative of its own (one made from the d20 creature) still rolls with it
    expect(modifierOf('builtin:pf2e-creature', { perception: 12, initiative: 3 })).toBe(3);
    expect(modifierOf('builtin:pf2e-hazard', { stealth: '+16 (expert)' })).toBe(16);
    // A simple hazard's Stealth is a DC to find it, no modifier
    expect(modifierOf('builtin:pf2e-hazard', { stealth: 'DC 26 (trained)' })).toBeNull();
  });

  it('counts a collection that follows its preset as unedited, and one with another source as edited', () => {
    const system = preset('D&D 5e');
    const own = system.rules.initiative!;
    expect(sameSystemRules(system.rules, { ...system.rules })).toBe(true);
    expect(sameSystemRules(system.rules, { ...system.rules, initiative: { ...own, modifier: { field: 'init' } } })).toBe(false);
    expect(sameSystemRules(system.rules, { ...system.rules, initiative: { ...own, modifier: { field: 'initiative', abilityScore: true } } })).toBe(false);
  });
});
