import { vi } from 'vitest';
import { TFile } from 'obsidian';
import { CampaignService } from '../../src/app/campaigns/CampaignService';
import { COLLECTION_SETTINGS_CHANGED } from '../../src/app/services/assetEvents';
import { PlayedRules } from '../../src/app/campaigns/playedRules';
import { copyMapObjects, pasteClipboard } from '../../src/app/clipboard/mapClipboardActions';
import type { RulesLookup } from '../../src/app/gameSystems/mapRules';
import { StatblockTokenSync } from '../../src/app/plugin/StatblockTokenSync';
import { playedResources, resourceRules } from '../../src/app/resources/collectionResources';
import { readAlike } from '../../src/app/resources/rulesFollowing';
import { tokenFromFile, tokenToFile } from '../../src/app/resources/resourceFileFormat';
import type { ResourceDefinition } from '../../src/app/resources/resourceTypes';
import { getHistoryStore } from '../../src/app/stores/history';
import type { ViewAtlasStore } from '../../src/app/storeFactory';
import type { TokenEntity } from '../../src/app/types';
import type { TokenInput } from '../../src/app/types/viewState';
import { dnd5eSystem } from '../mocks/playedCampaignWorld';
import { HP, STRESS } from '../mocks/resourceFixtures';
import { statblockFixture } from '../mocks/statblockTokenSync';
import { CAMPAIGN, CAMPAIGN_FOLDER, campaignFile, CHARACTERS_PATH, fileChanged, partyDevice, settle, type PartyDevice } from './partyDevice';

const HOPE: ResourceDefinition = { ...HP, key: 'hope', name: 'Hope', field: 'hope', defeatedWhenSpent: false };

/** The collection reads hit points where the campaign reads other ones, counts stress up where the campaign counts it down, and has no hope. */
export const COLLECTION: readonly ResourceDefinition[] = [{ ...HP, field: 'hit_point' }, { ...STRESS, field: 'stress', direction: 'fills' }];
export const SYSTEM: readonly ResourceDefinition[] = [HP, { ...STRESS, field: 'stress', direction: 'drains' }, HOPE];
export const OTHER_SYSTEM: readonly ResourceDefinition[] = [{ ...HP, field: 'alt_hp' }, { ...STRESS, field: 'stress', direction: 'drains' }, { ...HOPE, direction: 'fills' }];

export const CAVE = 'atlas-vtt/collections/dungeon/scenes/cave.atlasmap';
export const TOWER = 'atlas-vtt/collections/dungeon/scenes/tower.atlasmap';
/** A scene of a collection that reads everything as the campaign does. */
export const KEEP = 'atlas-vtt/collections/keep/scenes/keep.atlasmap';

const NOTE = 'Party/Sheet.md';

export interface OpenScene {
  readonly store: ViewAtlasStore;
  token(id: string): TokenEntity | undefined;
  /** The token as the scene's file holds it now. */
  filed(id: string): Record<string, unknown>;
  close(): void;
}

/** What a vault holds that outlives a session, and what another device gets of it: the campaign's files, the note as it reads, and how the scenes' collection reads resources. */
export interface Vault {
  readonly collection: readonly ResourceDefinition[];
  readonly files: Readonly<Record<string, string>>;
  readonly sheet: Record<string, unknown>;
}

/** A game master's Atlas with a campaign whose 5e reads resources otherwise than the scenes' collection; nothing is played yet. */
export interface ReadingsTable extends PartyDevice {
  readonly service: CampaignService;
  readonly statblockReads: ReturnType<typeof vi.fn>;
  /** Opens a scene as the map view does: it joins the party, its tokens follow the rules, and each new token is prepared for drawing. */
  open(mapPath: string, tokens: readonly TokenInput[]): OpenScene;
  definitions(): readonly ResourceDefinition[];
  /** The collection's own resources, saved in its settings. */
  editCollection(resources: readonly ResourceDefinition[]): void;
  /** Whether the asset index was read, which knows the scenes' collections; every scene hears of it. */
  indexRead(read: boolean): void;
  /** The note every token links, edited. */
  editNote(changes: Record<string, unknown>): Promise<void>;
  undo(scene: OpenScene): void;
  copy(scene: OpenScene, id: string): Promise<void>;
  paste(scene: OpenScene): Promise<string>;
  /** The vault once everything that waits is written. */
  vaultNow(): Promise<Vault>;
  /** The campaign's files as another device wrote them, delivered by the vault's sync. */
  synced(files: Vault['files']): Promise<void>;
  /** What the campaign's file keeps of Ayla. */
  kept(): Record<string, Record<string, unknown>> | undefined;
  close(): void;
}

/** A token of the library's `assetId`, hurt by the collection's rules. */
export const hurt = (id: string, assetId: string): TokenInput => ({
  id, kind: 'character', x: 0, y: 0, name: id, assetId, imagePath: `tokens/${assetId.replace('pc-', '')}.png`, statblockPath: NOTE,
  resources: { hp: { current: 28, max: 31 }, stress: { current: 2, max: 6 } },
} as TokenInput);

const newVault = (characters?: unknown): Vault => ({
  collection: COLLECTION,
  sheet: { name: 'Sheet', hp: 20, hit_point: 31, alt_hp: 50, stress: 6, hope: 6 },
  files: {
    [`${CAMPAIGN_FOLDER}/campaign.json`]: campaignFile({ system: { ...dnd5eSystem(), resources: SYSTEM } }),
    ...(characters !== undefined && { [CHARACTERS_PATH]: JSON.stringify({ format: 1, campaignId: CAMPAIGN, characters }) }),
  },
});

/** An Atlas over `vault`. With `lateLibrary` it stands as at a start of Obsidian that has not read the library yet, which `indexRead(true)` then has. */
export async function readingsTable(vault: Vault = newVault(), lateLibrary = false): Promise<ReadingsTable> {
  let { sheet, collection } = vault;
  let rules: PlayedRules | null = null;
  let indexed = !lateLibrary;
  let libraryRead = (): void => undefined;
  const library = lateLibrary ? new Promise<void>((resolve) => { libraryRead = resolve; }) : Promise.resolve();
  const syncs = new Set<StatblockTokenSync>();
  const lookup: RulesLookup = {
    getCollectionForMap: (path) => (indexed ? path.split('/')[2] ?? null : null),
    getCollectionSettings: (id) => ({ conditions: [], resources: [...(id === 'keep' ? SYSTEM : collection)] }),
    playedSystem: () => rules?.played() ?? null,
    restingSystem: () => rules?.resting() ?? null,
  };
  const device = partyDevice({ ...vault.files }, null, (mapPath) => resourceRules(lookup, mapPath ?? CAVE), undefined, library, async () => readAlike(sheet, 'drains:hp', 'drains:hitpoints'));
  await (lateLibrary ? device.characters.load() : device.ready);
  const { app } = device.vault;
  const noteChanged = new Set<(file: TFile) => Promise<void>>();
  vi.spyOn(app.metadataCache, 'on').mockImplementation(((_name: string, callback: (file: TFile) => Promise<void>) => (noteChanged.add(callback), {})) as never);
  vi.spyOn(app.metadataCache, 'getFileCache').mockImplementation(() => ({ frontmatter: sheet }) as never);
  const settingsSaved = new Set<() => void>();
  vi.spyOn(app.workspace, 'on').mockImplementation(((name: string, callback: () => void) => {
    if (name === COLLECTION_SETTINGS_CHANGED) settingsSaved.add(callback);
    return {};
  }) as never);
  rules = PlayedRules.open(app, device.campaigns, device.play);
  const { links } = statblockFixture();
  links.readStatblockRecord.mockImplementation(async () => ({ fields: sheet }));
  const closes: (() => void)[] = [];
  return {
    ...device,
    service: new CampaignService(device.campaigns),
    statblockReads: links.readStatblockRecord,
    open: (mapPath, tokens) => {
      const store = device.openView();
      const view = `view-${device.stores.length}`;
      store.getState().setPersistenceEnabled(false);
      store.getState().setMapPath(mapPath);
      const sync = new StatblockTokenSync(app, store, links, () => resourceRules(lookup, mapPath));
      syncs.add(sync);
      const stops = [
        rules!.onChange(() => sync.followRules()),
        store.subscribe((state, before) => { for (const token of Object.values(state.objects.tokens)) if (!before.objects.tokens[token.id]) void sync.prepareToken(token); }),
      ];
      store.getState().addTokens([...tokens]);
      sync.followRules();
      const close = (): void => {
        for (const stop of stops) stop();
        sync.destroy();
        syncs.delete(sync);
        device.sync.unregisterStore(view);
      };
      closes.push(close);
      return {
        store, close,
        token: (id) => store.getState().objects.tokens[id],
        filed: (id) => JSON.parse(JSON.stringify(tokenToFile(store.getState().objects.tokens[id]!))) as Record<string, unknown>,
      };
    },
    definitions: () => playedResources(resourceRules(lookup, CAVE)),
    editCollection: (resources) => {
      collection = resources;
      // As `onMapRulesChange` tells a map of it
      if (!lookup.playedSystem()) for (const sync of syncs) sync.followRules();
      for (const saved of settingsSaved) saved();
      device.sync.collectionRulesChanged();
    },
    indexRead: (read) => {
      indexed = read;
      if (read) libraryRead();
      for (const sync of syncs) sync.followRules();
    },
    editNote: async (changes) => {
      sheet = { ...sheet, ...changes };
      await Promise.all([...noteChanged].map((changed) => changed(new TFile(NOTE))));
    },
    undo: ({ store }) => { getHistoryStore(store)!.getState().undo(); },
    copy: async ({ store }, id) => { await copyMapObjects(store, [id]); },
    paste: async ({ store }) => (await pasteClipboard(store, { x: 300, y: 300 }))[0]!,
    vaultNow: async () => {
      await Promise.all([device.sync.flush(), device.campaigns.flush()]);
      return { files: Object.fromEntries(device.vault.files), sheet, collection };
    },
    synced: async (files) => {
      for (const [path, text] of Object.entries(files)) {
        if (device.vault.files.get(path) === text) continue;
        device.vault.files.set(path, text);
        fileChanged(device, path);
      }
      await settle();
    },
    kept: () => (JSON.parse(device.vault.files.get(CHARACTERS_PATH) ?? '{}') as { characters?: Record<string, Record<string, Record<string, unknown>>> }).characters?.['pc-ayla'],
    close: () => {
      for (const close of closes.splice(0)) close();
      device.release();
      PlayedRules.release(app);
    },
  };
}

/** The scene's tokens as its file gives them back. */
export const filedTokens = (scene: OpenScene): TokenInput[] =>
  Object.keys(scene.store.getState().objects.tokens).map((id) => tokenFromFile(scene.filed(id)) as TokenInput);

/** The scene opened again from what its file holds. */
export const reopened = (table: ReadingsTable, mapPath: string, scene: OpenScene): OpenScene => {
  const tokens = filedTokens(scene);
  scene.close();
  return table.open(mapPath, tokens);
};

export { newVault, settle };
