import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignService } from '../../../../src/app/campaigns/CampaignService';
import { BUILT_IN_SYSTEM_PRESETS } from '../../../../src/app/gameSystems/builtInPresets';
import { rulesOfPreset } from '../../../../src/app/gameSystems/systemRules';
import { appCampaignChoices } from '../../../../src/app/online/gm/campaignChoices.ts';
import { appTableRules } from '../../../../src/app/online/gm/tableRules.ts';
import { mapConditions } from '../../../../src/app/gameSystems/mapRules';
import { rulesLookup } from '../../../../src/app/services/mapRules';
import { DND5E, DUNGEON_MAP, dnd5eSystem, playedCampaignWorld, releasePlayedCampaignWorlds } from '../../../mocks/playedCampaignWorld';

const CAIRN = BUILT_IN_SYSTEM_PRESETS.find((preset) => preset.id === 'builtin:cairn')!;
const cairn = { ...rulesOfPreset(CAIRN), systemPresetId: CAIRN.id };
const fifth = { ...rulesOfPreset(DND5E), systemPresetId: DND5E.id };

afterEach(() => {
  releasePlayedCampaignWorlds();
  vi.restoreAllMocks();
});

describe('whose rules a campaign\'s table plays by', () => {
  it('is a choice only where the campaign\'s rules differ from the collection of the map', () => {
    expect(appTableRules(playedCampaignWorld(fifth).app, 'saga', DUNGEON_MAP)).toBeNull();
    const other = playedCampaignWorld(cairn);
    expect(appTableRules(other.app, 'saga', DUNGEON_MAP)).toEqual({ owner: 'campaign', campaign: 'D&D 5e', collection: 'Cairn' });
    // A map outside every collection has no rules of its own to go back to.
    expect(appTableRules(other.app, 'saga', 'elsewhere.atlasmap')).toBeNull();
    expect(appTableRules(playedCampaignWorld({ conditions: [] }).app, 'saga', DUNGEON_MAP)).toMatchObject({ collection: null });
  });

  it('is one where the systems read alike but a condition has another id, which tokens carry', () => {
    const renamed = fifth.conditions.map((condition, index) => (index === 0 ? { ...condition, id: 'my-own' } : condition));
    expect(appTableRules(playedCampaignWorld({ ...fifth, conditions: renamed }).app, 'saga', DUNGEON_MAP)).toMatchObject({ owner: 'campaign' });
  });

  it('changes what a played map reads at once, and keeps the campaign\'s own system for later', () => {
    const world = playedCampaignWorld(cairn);
    const choices = appCampaignChoices(world.app);
    const shown = (): string[] => mapConditions(rulesLookup(world.app), DUNGEON_MAP).map((condition) => condition.id);
    world.play.play('saga');
    expect(shown()).toEqual(DND5E.rules.conditions.map((condition) => condition.id));

    choices.useRules('saga', 'collection');
    expect(shown()).toEqual(CAIRN.rules.conditions.map((condition) => condition.id));
    expect(appTableRules(world.app, 'saga', DUNGEON_MAP)?.owner).toBe('collection');
    expect(world.storedSystem()).toEqual(dnd5eSystem());

    choices.useRules('saga', 'campaign');
    expect(shown()).toEqual(DND5E.rules.conditions.map((condition) => condition.id));
    expect(world.campaigns.current()[0]).not.toHaveProperty('useCollectionRules');
  });

  it('starts from the system the GM picks next, not from the resting one', () => {
    const world = playedCampaignWorld(cairn);
    const service = new CampaignService(world.campaigns);
    service.update('saga', { system: { dice: { defaultRoll: '2d6', crit: 'none' } } });
    service.useCollectionRules('saga', true);
    expect(service.get('saga')?.system).toBeUndefined();
    const { defaultWidgets: _widgets, ...picked } = cairn;
    service.update('saga', { system: picked });
    expect(service.get('saga')?.system?.dice).toBeUndefined();
    expect(service.get('saga')?.system?.systemPresetId).toBe(CAIRN.id);
  });
});
