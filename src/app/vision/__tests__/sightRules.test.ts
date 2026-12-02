import { describe, expect, it } from 'vitest';
import { BUILT_IN_SENSES, GENERIC_SENSES } from '../../gameSystems/senses';
import { sameSightRules, type SightRules } from '../sightRules';

const DND = BUILT_IN_SENSES['builtin:dnd5e']!;

describe('sameSightRules', () => {
  it('differ when the same own list is read with another game system, or with none known', () => {
    const own = GENERIC_SENSES.filter((sense) => sense.id !== 'darkvision');
    const removed: SightRules = { definitions: own, system: GENERIC_SENSES, conditions: [] };
    expect(sameSightRules(removed, { definitions: own, system: DND, conditions: [] })).toBe(false);
    expect(sameSightRules(removed, { definitions: own, conditions: [] })).toBe(false);
    expect(sameSightRules(removed, { definitions: [...own], system: [...GENERIC_SENSES], conditions: [] })).toBe(true);
  });
});
