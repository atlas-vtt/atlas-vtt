// @vitest-environment jsdom
import type { Plugin } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampaignFiles } from '../../src/app/campaigns/CampaignFiles';
import { CampaignPlay } from '../../src/app/campaigns/campaignPlay';
import { PartySync } from '../../src/app/campaigns/partyValues/PartySync';
import { registerPartySync } from '../../src/app/plugin/partySync';
import { AssetService } from '../../src/app/services/AssetService';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { HP } from '../mocks/resourceFixtures';
import { CAMPAIGN, CAMPAIGN_FOLDER, campaignFile, CHARACTERS_PATH, settle } from '../helpers/partyDevice';

const NOTE = '---\nname: Ayla\nhp: 20\nhit_point: 31\n---\n';
const newApp = (): void => { (AssetService as unknown as { instance: null }).instance = null; };

const ends: (() => void)[] = [];
beforeEach(newApp);
afterEach(() => {
  for (const end of ends.splice(0)) end();
  vi.restoreAllMocks();
});

/** A vault whose library an Atlas wrote: the collection `dungeon`, which reads its hit points from `hit_point`, and Ayla. */
async function libraryOf(): Promise<{ files: Record<string, string>; ayla: string }> {
  const { app, files } = createInMemoryApp({ files: { 'ayla.webp': '', 'Ayla.md': NOTE } });
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  await assets.createCollection('dungeon');
  await assets.updateCollectionSettings('dungeon', { resources: [{ ...HP, field: 'hit_point' }] });
  const ayla = await assets.addTokenAsset({ name: 'Ayla', imagePath: 'ayla.webp', statblockPath: 'Ayla.md', collection: 'dungeon', tags: [], playerCharacter: true });
  newApp();
  return { files: Object.fromEntries(files), ayla: ayla.id };
}

/** A start of Obsidian with a campaign that was played, whose characters an Atlas before 0.25 kept; the library is checked against the vault, which Obsidian has listed or not yet, until `checked`. */
async function started(kept: { current: number; max: number }, listed: boolean, playing = true): Promise<{ store: ViewAtlasStore; ayla: string; assets: AssetService; checked(): Promise<void>; onDisk(): unknown }> {
  const { files, ayla } = await libraryOf();
  const characters = { format: 1, campaignId: CAMPAIGN, characters: { [ayla]: { resources: { hp: kept } } } };
  const vault = createInMemoryApp({ files: { ...files, [`${CAMPAIGN_FOLDER}/campaign.json`]: campaignFile(), [CHARACTERS_PATH]: JSON.stringify(characters) } });
  const { app } = vault;
  const listeners = new Map<string, (() => void)[]>();
  Object.assign(app.workspace, {
    on: (name: string, listener: () => void) => (listeners.set(name, [...(listeners.get(name) ?? []), listener]), {}),
    trigger: (name: string) => { for (const listener of listeners.get(name) ?? []) listener(); },
  });
  let layoutReady = (): void => undefined;
  if (!listed) Object.assign(app.workspace, { layoutReady: false, onLayoutReady: (then: () => void) => { layoutReady = then; } });
  const assets = AssetService.getInstance(app);
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const check = assets.reconcileWithVault.bind(assets);
  vi.spyOn(assets, 'reconcileWithVault').mockImplementation(async (...args) => {
    await held;
    return check(...args);
  });
  if (playing) CampaignPlay.forApp(app).play(CAMPAIGN);
  const campaigns = CampaignFiles.open(app);
  const plugin = { app, registerEvent: vi.fn(), register: (end: () => void) => ends.push(end) } as unknown as Plugin;
  registerPartySync(plugin, campaigns, campaigns.load());
  ends.push(() => CampaignFiles.release(app));
  // The view of a map that was open when Obsidian closed is there before anything is read
  const store = createViewAtlasStore(app, `at-start-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.setState({ isMapLoading: true });
  PartySync.forApp(app)!.registerStore('view', store);
  return {
    store, ayla, assets,
    checked: async () => {
      layoutReady();
      release();
      await settle();
      await PartySync.forApp(app)!.flush();
    },
    onDisk: () => (JSON.parse(vault.files.get(CHARACTERS_PATH)!) as { characters: unknown }).characters,
  };
}

describe('a campaign that was played as Obsidian closed', () => {
  it.each([
    ['is still being checked', true], ['waits to be checked until Obsidian has listed the vault', false],
  ])('takes nothing from a restored map while the library %s, though its tokens are in memory by then', async (_until, listed) => {
    const at = await started({ current: 6, max: 31 }, listed);
    await vi.waitFor(() => expect(at.assets.loadedTokenAssets()).toHaveLength(1));
    at.store.getState().setMapPath('atlas-vtt/collections/dungeon/scenes/cave.atlasmap');
    const [id] = at.store.getState().addTokens([{ kind: 'character', x: 0, y: 0, name: 'Ayla', imagePath: 'ayla.webp', assetId: at.ayla, statblockPath: 'Ayla.md', resources: { hp: { current: 28, max: 31 } } }]);
    at.store.setState({ isMapLoading: false });
    await settle();
    expect(at.store.getState().objects.tokens[id!]?.resources?.hp).toEqual({ current: 28, max: 31 });
    expect(at.onDisk()).toEqual({ [at.ayla]: { resources: { hp: { current: 6, max: 31 } } } });

    await at.checked();
    expect(at.store.getState().objects.tokens[id!]?.resources?.hp).toEqual({ current: 6, max: 31 });
    expect(at.onDisk()).toEqual({ [at.ayla]: { resources: { hp: { current: 6, max: 31, reading: 'drains:hitpoint' } } } });
  });
});

describe('a campaign nobody plays, whose characters an Atlas before 0.25 kept', () => {
  it('has its file left alone, until its characters\' collection counts otherwise: then each number keeps the reading it was by', async () => {
    const at = await started({ current: 6, max: 31 }, true, false);
    await at.checked();
    expect(at.onDisk()).toEqual({ [at.ayla]: { resources: { hp: { current: 6, max: 31 } } } });
    await at.assets.updateCollectionSettings('dungeon', { resources: [{ ...HP, field: 'alt_hp' }] });
    await at.checked();
    expect(at.onDisk()).toEqual({ [at.ayla]: { resources: { hp: { current: 6, max: 31, reading: 'drains:hitpoint' } } } });
  });
});
