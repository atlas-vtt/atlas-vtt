// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignService } from '../../src/app/campaigns/CampaignService';
import { PlayedRules } from '../../src/app/campaigns/playedRules';
import type { RulesLookup } from '../../src/app/gameSystems/mapRules';
import { StatblockTokenSync } from '../../src/app/plugin/StatblockTokenSync';
import { resourceRules } from '../../src/app/resources/collectionResources';
import type { ResourceDefinition } from '../../src/app/resources/resourceTypes';
import type { ViewAtlasStore } from '../../src/app/storeFactory';
import type { TokenInput } from '../../src/app/types/viewState';
import { CAMPAIGN, CAMPAIGN_FOLDER, campaignFile, CHARACTERS_PATH, partyDevice, placed, type PartyDevice } from '../helpers/partyDevice';
import { dnd5eSystem } from '../mocks/playedCampaignWorld';
import { HP } from '../mocks/resourceFixtures';
import { statblockFixture } from '../mocks/statblockTokenSync';

/** The collection reads the hit points of the sheet where the campaign's 5e reads its `hp`. */
const SHEET = { name: 'Ayla', hp: 20, hit_point: 31 };
const SHEET_HP: ResourceDefinition = { ...HP, field: 'hit_point' };
const MAP = 'atlas-vtt/collections/dungeon/scenes/cave.atlasmap';

interface Table extends PartyDevice {
  service: CampaignService;
  /** Opens a scene as the map view does: it joins the party, and its tokens follow the rules. */
  openScene(hp: number): ViewAtlasStore;
  close(): void;
}

const open: Table[] = [];

/** A device whose campaign has 5e of its own, over scenes of a collection that reads hit points elsewhere; nothing is played yet. */
async function table(characters?: unknown): Promise<Table> {
  const files = {
    [`${CAMPAIGN_FOLDER}/campaign.json`]: campaignFile({ system: dnd5eSystem() }),
    ...(characters !== undefined && { [CHARACTERS_PATH]: JSON.stringify({ format: 1, campaignId: CAMPAIGN, characters }) }),
  };
  const lookup: RulesLookup = {
    getCollectionForMap: () => 'dungeon',
    getCollectionSettings: () => ({ conditions: [], resources: [SHEET_HP] }),
    playedSystem: () => rules?.played() ?? null,
    restingSystem: () => rules?.resting() ?? null,
  };
  let rules: PlayedRules | null = null;
  const device = partyDevice(files, null, () => resourceRules(lookup, MAP));
  await device.ready;
  const { app } = device.vault;
  rules = PlayedRules.open(app, device.campaigns, device.play);
  const { links } = statblockFixture();
  links.readStatblockRecord.mockResolvedValue({ fields: SHEET });
  const syncs: StatblockTokenSync[] = [];
  const made: Table = {
    ...device,
    service: new CampaignService(device.campaigns),
    openScene: (hp) => {
      const store = device.openView();
      store.getState().setPersistenceEnabled(false);
      store.getState().setMapPath(MAP);
      store.getState().addTokens([{ ...placed('pc-ayla', hp), id: 'ayla', statblockPath: 'Party/Ayla.md', resources: { hp: { current: hp, max: 31 } } } as TokenInput]);
      const sync = new StatblockTokenSync(app, store, links, () => resourceRules(lookup, MAP));
      rules?.onChange(() => sync.followRules());
      sync.followRules();
      syncs.push(sync);
      return store;
    },
    close: () => {
      for (const sync of syncs) sync.destroy();
      device.release();
      PlayedRules.release(app);
    },
  };
  open.push(made);
  return made;
}

const hp = (store: ViewAtlasStore): unknown => store.getState().objects.tokens.ayla?.resources?.hp;
const kept = (at: Table): unknown => (JSON.parse(at.vault.files.get(CHARACTERS_PATH) ?? '{}') as { characters?: Record<string, { resources: Record<string, unknown> }> }).characters?.['pc-ayla']?.resources.hp;

afterEach(() => {
  for (const each of open.splice(0)) each.close();
  vi.restoreAllMocks();
});

describe('a player character while its campaign reads hit points otherwise than its scenes\' collection', () => {
  it('has the damage of the table on every scene by both rules, in the campaign\'s file too', async () => {
    const at = await table();
    const cave = at.openScene(28);
    const tower = at.openScene(31);
    at.play.play(CAMPAIGN);
    await vi.waitFor(() => expect([hp(cave), hp(tower)]).toEqual([{ current: 20, max: 20 }, { current: 20, max: 20 }]));
    at.setHp(cave, 'ayla', 12);
    expect(hp(tower)).toEqual({ current: 12, max: 20 });
    await at.sync.flush();
    expect(kept(at)).toMatchObject({ current: 12, max: 20, collection: { current: 20, max: 31 } });

    at.play.stop();
    await vi.waitFor(() => expect([hp(cave), hp(tower)]).toEqual([{ current: 20, max: 31 }, { current: 23, max: 31 }]));
    await at.sync.flush();
    // Turning home is no edit: the next table finds the campaign's own number
    expect(kept(at)).toMatchObject({ current: 12, max: 20 });
    at.play.play(CAMPAIGN);
    await vi.waitFor(() => expect([hp(cave), hp(tower)]).toEqual([{ current: 12, max: 20 }, { current: 12, max: 20 }]));
  });

  it('keeps its damage through Collection and back while the table runs, on a scene opened between too', async () => {
    const at = await table();
    const cave = at.openScene(28);
    at.play.play(CAMPAIGN);
    await vi.waitFor(() => expect(hp(cave)).toEqual({ current: 20, max: 20 }));
    at.setHp(cave, 'ayla', 12);
    at.service.useCollectionRules(CAMPAIGN, true);
    await vi.waitFor(() => expect(hp(cave)).toEqual({ current: 20, max: 31 }));
    // A scene the campaign's rules were never played on
    const tower = at.openScene(31);
    await vi.waitFor(() => expect(hp(tower)).toEqual({ current: 20, max: 31 }));
    at.setHp(tower, 'ayla', 17);
    expect(hp(cave)).toEqual({ current: 17, max: 31 });
    expect(at.sync.value(CAMPAIGN, 'pc-ayla', 'hp')).toEqual({ current: 17, max: 31 });

    at.service.useCollectionRules(CAMPAIGN, false);
    await vi.waitFor(() => expect([hp(cave), hp(tower)]).toEqual([{ current: 9, max: 20 }, { current: 9, max: 20 }]));
    expect(at.sync.value(CAMPAIGN, 'pc-ayla', 'hp')).toEqual({ current: 9, max: 20 });
  });

  it('takes the number an earlier Atlas kept as the campaign\'s, never as the collection\'s', async () => {
    const at = await table({ 'pc-ayla': { resources: { hp: { current: 12, max: 20 } } } });
    const cave = at.openScene(28);
    at.play.play(CAMPAIGN);
    await vi.waitFor(() => expect(hp(cave)).toEqual({ current: 12, max: 20 }));
    at.play.stop();
    // The character was hurt by 8 in the campaign, which this scene had not heard of
    await vi.waitFor(() => expect(hp(cave)).toEqual({ current: 20, max: 31 }));
  });

  it('keeps an earlier Atlas\'s number for the campaign while its maps play by their collections', async () => {
    const at = await table({ 'pc-ayla': { resources: { hp: { current: 12, max: 20 } } } });
    at.service.useCollectionRules(CAMPAIGN, true);
    const cave = at.openScene(28);
    at.play.play(CAMPAIGN);
    await at.sync.flush();
    expect(hp(cave)).toEqual({ current: 28, max: 31 });
    expect(kept(at)).toMatchObject({ current: 12, max: 20, collection: { current: 28, max: 31 } });
  });

  it('follows a change made without a scene, by the rules that apply', async () => {
    const at = await table();
    const cave = at.openScene(28);
    at.play.play(CAMPAIGN);
    await vi.waitFor(() => expect(hp(cave)).toEqual({ current: 20, max: 20 }));
    at.sync.setValue(CAMPAIGN, 'pc-ayla', 'hp', { current: 15, max: 20 });
    expect(hp(cave)).toEqual({ current: 15, max: 20 });
    await at.sync.flush();
    expect(kept(at)).toMatchObject({ current: 15, collection: { current: 23, max: 31 } });
  });
});
