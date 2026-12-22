import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignService } from '../../src/app/campaigns/CampaignService';
import { StatblockTokenSync } from '../../src/app/plugin/StatblockTokenSync';
import { TokenCollectionSync } from '../../src/app/plugin/TokenCollectionSync';
import { sceneToFile, tokenFromFile } from '../../src/app/resources/resourceFileFormat';
import { getHistoryStore } from '../../src/app/stores/history';
import type { Character } from '../../src/app/types';
import type { ResourceDefinition, ResourceValue } from '../../src/app/resources/resourceTypes';
import { createViewAtlasStore, type ViewAtlasState } from '../../src/app/storeFactory';
import type { CollectionSettings } from '../../src/app/types/collectionSettingsTypes';
import { DUNGEON_MAP, playedCampaignWorld, releasePlayedCampaignWorlds, type PlayedCampaignWorld } from '../mocks/playedCampaignWorld';
import { HP } from '../mocks/resourceFixtures';
import { character, statblockFixture } from '../mocks/statblockTokenSync';

/** A sheet that keeps its hit points under a key of its own, beside the usual one, and a list of spell slots. */
const SHEET = { name: 'Hero', hp: 20, hit_point: 31, slots: [3, 2] };
const SHEET_HP: ResourceDefinition = { ...HP, field: 'hit_point' };
const SLOTS: ResourceDefinition = { ...HP, key: 'slots', name: 'Slots', field: 'slots.0', color: '#3b82f6', defeatedWhenSpent: false };

interface OpenMap extends PlayedCampaignWorld {
  /** What the token `hero` holds of each resource. */
  held(id?: string): Record<string, ResourceValue> | undefined;
  campaign: CampaignService;
  /** The token as the scene holds it. */
  whole(): unknown;
  /** Changes the token. */
  token(changes: Parameters<ViewAtlasState['updateToken']>[1]): void;
  toggle(conditionId: string, on: boolean): void;
  /** The token as the scene's file would hold it now. */
  filed(id?: string): Record<string, unknown>;
  add(token: Character): void;
  undo(): void;
  close(): void;
}

/**
 * An open scene of the collection `dungeon` with one token, linked to `SHEET` unless `token` says otherwise, its rules followed as
 * `TokenRenderer` follows them: once when the map has loaded, and again whenever they change.
 */
function openMap(dungeon: CollectionSettings, token: Partial<Character>, world: PlayedCampaignWorld = playedCampaignWorld(dungeon)): OpenMap {
  const { links } = statblockFixture();
  links.readStatblockRecord.mockResolvedValue({ fields: SHEET });
  const store = createViewAtlasStore(world.app, 'campaign-resource-rules-test');
  store.getState().setPersistenceEnabled(false);
  store.getState().setMapPath(DUNGEON_MAP);
  store.getState().addTokens([character(token)]);
  const rules = new TokenCollectionSync(world.app, store.getState, {
    refreshRules: () => statblock.followRules(),
    refreshArt: async () => undefined,
  });
  const statblock = new StatblockTokenSync(world.app, store, links, rules.resourceRules);
  statblock.followRules();
  return {
    ...world,
    held: (id = 'hero') => store.getState().objects.tokens[id]?.resources,
    add: (token) => { store.getState().addTokens([token]); },
    campaign: new CampaignService(world.campaigns),
    whole: () => structuredClone(store.getState().objects.tokens.hero),
    token: (changes) => store.getState().updateToken('hero', changes),
    toggle: (conditionId, on) => store.getState().setTokensCondition(['hero'], conditionId, on),
    filed: (id = 'hero') => JSON.parse(JSON.stringify(sceneToFile(store.getState()).objects.tokens[id])) as Record<string, unknown>,
    undo: () => getHistoryStore(store)!.getState().undo(),
    close: () => { rules.destroy(); statblock.destroy(); },
  };
}

afterEach(() => {
  releasePlayedCampaignWorlds();
  vi.restoreAllMocks();
});

describe('a linked token while a campaign with a game system is played', () => {
  it('reads the statblock field the campaign\'s rules name, and follows it at once when it is changed there (#648)', async () => {
    const map = openMap({ conditions: [], resources: [SHEET_HP] }, { resources: { hp: { current: 31, max: 31 } } });
    // The campaign's 5e rules read `hp`, whatever the collection's read.
    map.play.play('saga');
    await vi.waitFor(() => expect(map.held()?.hp).toEqual({ current: 20, max: 20 }));

    map.campaign.update('saga', { system: { resources: [SHEET_HP] } });
    await vi.waitFor(() => expect(map.held()?.hp).toEqual({ current: 31, max: 31 }));
    map.close();
  });

  it('follows its collection\'s field again once play stops', async () => {
    const map = openMap({ conditions: [], resources: [SHEET_HP] }, { resources: { hp: { current: 31, max: 31 } } });
    map.play.play('saga');
    await vi.waitFor(() => expect(map.held()?.hp).toEqual({ current: 20, max: 20 }));
    map.play.stop();
    await vi.waitFor(() => expect(map.held()?.hp).toEqual({ current: 31, max: 31 }));
    map.close();
  });

  it('starts a resource the campaign\'s rules add, read from a dotted field as a collection\'s is', async () => {
    const ofCollection = openMap({ conditions: [], resources: [HP, SLOTS] }, { resources: { hp: { current: 20, max: 20 } } });
    await vi.waitFor(() => expect(ofCollection.held()?.slots).toEqual({ current: 3, max: 3 }));
    ofCollection.close();

    const ofCampaign = openMap({ conditions: [], resources: [HP] }, { resources: { hp: { current: 20, max: 20 } } });
    ofCampaign.play.play('saga');
    ofCampaign.campaign.update('saga', { system: { resources: [HP, SLOTS] } });
    await vi.waitFor(() => expect(ofCampaign.held()?.slots).toEqual({ current: 3, max: 3 }));
    ofCampaign.close();
  });

  it('gives a token back every condition and value it had once the table closes, whatever the campaign shows meanwhile', async () => {
    const map = openMap({ conditions: [], resources: [HP, SLOTS] }, { resources: { hp: { current: 13, max: 20 }, slots: { current: 1, max: 3 } } });
    map.token({ conditions: ['cursed', 'burning'], conditionValues: { burning: 3 } });
    const before = map.whole();
    map.play.play('saga');
    // The campaign's conditions are set and taken off while its table runs.
    map.toggle('dnd5e-blinded', true);
    await Promise.resolve();
    expect(map.whole()).toMatchObject({ conditions: ['cursed', 'burning', 'dnd5e-blinded'], conditionValues: { burning: 3 } });
    map.toggle('dnd5e-blinded', false);
    map.play.stop();
    await Promise.resolve();
    expect(map.whole()).toEqual(before);
    map.close();
  });

  it('starts no resource of a campaign that is not played: its rules apply only then', async () => {
    const map = openMap({ conditions: [], resources: [HP] }, { resources: { hp: { current: 20, max: 20 } } });
    map.campaign.update('saga', { system: { resources: [HP, SLOTS] } });
    await Promise.resolve();
    expect(map.held()).toEqual({ hp: { current: 20, max: 20 } });
    map.play.play('saga');
    await vi.waitFor(() => expect(map.held()?.slots).toEqual({ current: 3, max: 3 }));
    map.close();
  });
});

describe('what a token holds by its collection\'s rules while a campaign that reads the resource otherwise is played', () => {
  const COLLECTION: CollectionSettings = { conditions: [], resources: [SHEET_HP] };
  const HURT = { hp: { current: 28, max: 31 } };
  const played = async (map: OpenMap): Promise<void> => {
    map.play.play('saga');
    await vi.waitFor(() => expect(map.held()?.hp?.max).toBe(20));
  };
  const setHp = (map: OpenMap, current: number, max = 20): void => map.token({ resources: { ...map.held(), hp: { current, max } } });
  const stopped = async (map: OpenMap): Promise<Record<string, ResourceValue> | undefined> => {
    map.play.stop();
    await vi.waitFor(() => expect(map.held()?.hp?.max).toBe(31));
    return map.held();
  };

  it('comes back exactly when the table closes, and when the GM presses Collection', async () => {
    const map = openMap(COLLECTION, { resources: HURT });
    await played(map);
    expect(map.held()?.hp).toEqual({ current: 20, max: 20 });
    map.campaign.useCollectionRules('saga', true);
    await vi.waitFor(() => expect(map.held()?.hp).toEqual({ current: 28, max: 31 }));
    map.campaign.useCollectionRules('saga', false);
    await vi.waitFor(() => expect(map.held()?.hp).toEqual({ current: 20, max: 20 }));
    expect(await stopped(map)).toEqual(HURT);
    map.close();
  });

  it.each([
    ['damage is taken', 15, 23],
    ['the dead stay dead', 0, 0],
    ['damage that did not kill does not kill', 1, 9],
  ])('carries what changed in play: %s', async (_name, inPlay, after) => {
    const map = openMap(COLLECTION, { resources: HURT });
    await played(map);
    setHp(map, inPlay);
    expect((await stopped(map))?.hp).toEqual({ current: after, max: 31 });
    map.close();
  });

  it('heals to full with the campaign\'s full, and remembers the campaign\'s own value for the next table', async () => {
    const map = openMap(COLLECTION, { resources: { hp: { current: 9, max: 31 } } });
    await played(map);
    setHp(map, 4);
    expect((await stopped(map))?.hp).toEqual({ current: 4, max: 31 });
    await played(map);
    expect(map.held()?.hp).toEqual({ current: 4, max: 20 });
    setHp(map, 20);
    expect((await stopped(map))?.hp).toEqual({ current: 31, max: 31 });
    map.close();
  });

  it('is what the scene\'s file holds all along, so a crash, a reload or an older Atlas loses nothing', async () => {
    const map = openMap(COLLECTION, { resources: HURT });
    await played(map);
    setHp(map, 12);
    const file = map.filed();
    expect(file.hp).toEqual({ current: 20, max: 31 });
    map.close();

    // Reloaded while the table runs: the campaign's value is there again
    const again = openMap(COLLECTION, tokenFromFile(file), map);
    await vi.waitFor(() => expect(again.held()?.hp).toEqual({ current: 12, max: 20 }));
    expect(again.filed()).toEqual(file);
    again.close();

    // Reloaded without it
    map.play.stop();
    const home = openMap(COLLECTION, tokenFromFile(file), map);
    await Promise.resolve();
    expect(home.held()?.hp).toEqual({ current: 20, max: 31 });
    home.close();
  });

  it('keeps a maximum set by hand in play to the campaign, and one set before to both', async () => {
    const map = openMap(COLLECTION, { resources: HURT });
    await played(map);
    map.token({ resources: { hp: { current: 25, max: 25 } }, overriddenMax: ['hp'] });
    map.play.stop();
    await vi.waitFor(() => expect(map.held()?.hp).toEqual({ current: 31, max: 31 }));
    expect(map.filed()).not.toHaveProperty('maxHpOverridden');
    map.close();

    const byHand = openMap(COLLECTION, { resources: { hp: { current: 35, max: 40 } }, overriddenMax: ['hp'] });
    byHand.play.play('saga');
    await vi.waitFor(() => expect(byHand.whole()).toHaveProperty('otherReadings'));
    expect(byHand.held()?.hp).toEqual({ current: 35, max: 40 });
    setHp(byHand, 30, 40);
    byHand.play.stop();
    await vi.waitFor(() => expect(byHand.held()?.hp).toEqual({ current: 30, max: 40 }));
    expect(byHand.whole()).toMatchObject({ overriddenMax: ['hp'] });
    byHand.close();
  });

  it('reads a resource that counts the other way the campaign\'s way, without a statblock too', async () => {
    const STRESS_LEFT: ResourceDefinition = { ...HP, key: 'stress', name: 'Stress', field: 'stress', direction: 'drains', defeatedWhenSpent: false };
    const map = openMap({ conditions: [], resources: [HP, { ...STRESS_LEFT, direction: 'fills' }] }, { statblockPath: undefined, resources: { stress: { current: 2, max: 6 } } } as Partial<Character>);
    map.campaign.update('saga', { system: { resources: [HP, STRESS_LEFT] } });
    map.play.play('saga');
    await vi.waitFor(() => expect(map.held()?.stress).toEqual({ current: 4, max: 6 }));
    map.token({ resources: { stress: { current: 3, max: 6 } } });
    map.play.stop();
    await vi.waitFor(() => expect(map.held()?.stress).toEqual({ current: 3, max: 6 }));
    expect(map.filed().stress).toEqual({ current: 3, max: 6 });
    map.close();
  });

  it('is what an undo leaves behind, whichever rules apply by then', async () => {
    const map = openMap(COLLECTION, { resources: HURT });
    map.token({ x: 50 });
    await played(map);
    setHp(map, 12);
    map.play.stop();
    await vi.waitFor(() => expect(map.held()?.hp).toEqual({ current: 20, max: 31 }));
    // The step holds the token as the campaign read it
    map.undo();
    await vi.waitFor(() => expect(map.held()?.hp).toEqual(HURT.hp));
    // The step before it holds the token as the collection does
    map.play.play('saga');
    await vi.waitFor(() => expect(map.held()?.hp).toEqual({ current: 20, max: 20 }));
    map.undo();
    await vi.waitFor(() => expect(map.held()?.hp).toEqual({ current: 20, max: 20 }));
    expect(map.filed()).toMatchObject({ x: 10, hp: HURT.hp });
    map.close();
  });

  it('starts by the collection when the token joins during play, and follows the campaign at once', async () => {
    const map = openMap(COLLECTION, { resources: HURT });
    await played(map);
    map.add(character({ id: 'late', resources: { hp: { current: 31, max: 31 } } }));
    await vi.waitFor(() => expect(map.held('late')?.hp).toEqual({ current: 20, max: 20 }));
    expect(map.filed('late').hp).toEqual({ current: 31, max: 31 });
    map.close();
  });
});
