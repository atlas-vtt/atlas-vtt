import { afterEach, describe, expect, it } from 'vitest';
import { DND_5E } from '../../src/app/gameSystems/presets/dnd5e';
import { translateRuleDefaults } from '../../src/app/gameSystems/translateRuleDefaults';
import { setLocale } from '../../src/app/i18n';
import { TRANSLATIONS } from '../../src/app/i18n/languages';

afterEach(() => setLocale('en', TRANSLATIONS));

describe('translate saved rule names', () => {
  it('creates translated overrides for inherited movement and changes only the registered fields', () => {
    setLocale('it', TRANSLATIONS);
    const settings = {
      systemPresetId: DND_5E.id,
      conditions: DND_5E.rules.conditions,
      gridDefaults: { ...DND_5E.rules.gridDefaults, unitType: 'meters' as const },
    };
    const plan = translateRuleDefaults(settings);
    expect(plan).toMatchObject({ found: 17, translated: 17 });
    expect(Object.keys(plan.changes).sort()).toEqual(['conditions', 'movement']);
    expect(plan.changes.movement?.speed).toBe(9);
    expect(plan.changes.movement?.steps.map(({ name }) => name)).toEqual(['Movimento', 'Scatto']);
    expect(translateRuleDefaults({ ...settings, ...plan.changes }).changes).toEqual({});
  });

  it('preserves custom names, colours and multipliers', () => {
    setLocale('it', TRANSLATIONS);
    const move = { name: 'Move', multiple: 1.5, color: '#666666' };
    const dash = { name: 'Corsa furtiva', multiple: 3, color: '#ee5511' };
    const settings = { systemPresetId: DND_5E.id, conditions: [], movement: { speed: 12, steps: [move, dash], countPerTurn: true } };
    expect(translateRuleDefaults(settings)).toEqual({
      changes: { movement: { ...settings.movement, steps: [{ ...move, name: 'Movimento' }, dash] } },
      found: 1,
      translated: 1,
    });
    expect(translateRuleDefaults({ ...settings, systemPresetId: 'my-custom-system' }).changes).toEqual({});
  });
});
