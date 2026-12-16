// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasView } from '../../src/app/atlas-view';
import { storeEncounter } from '../../src/app/encounters/encounterSaveService';
import { encounterThumbnailPath } from '../../src/app/encounters/encounterThumbnailFile';
import { redrawEncounterThumbnail } from '../../src/app/encounters/storedEncounterThumbnail';
import { useEncounterDraft } from '../../src/app/packages/components/asset-manager/encounter-builder/useEncounterDraft';
import { useAssetData } from '../../src/app/packages/components/asset-manager/hooks/useAssetData';
import type { EncounterAsset as EncounterCard } from '../../src/app/packages/components/asset-manager/types';
import { spawnEncounterTokens } from '../../src/app/packages/components/asset-manager/utils/tokenSpawnService';
import { prepareCollectionExport } from '../../src/app/services/collectionBundle/collectionExport';
import { AssetService, type Asset, type EncounterAsset } from '../../src/app/services/AssetService';
import { RECORD_KEY } from '../../src/app/services/library/recordFile';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

const ui: { app: App | null } = { app: null };
vi.mock('../../src/app/react/root/AtlasUIContext', () => ({ useAtlasUI: () => ({ app: ui.app, view: null }) }));
vi.mock('../../src/app/react/ViewStoreContext', () => ({ useOptionalAtlasStore: (_selector: unknown, fallback: unknown) => fallback }));
/** The drawing alone is left out: a thumbnail's bytes name the art it was drawn from. */
vi.mock('../../src/app/encounters/encounterThumbnail', () => ({
  generateEncounterThumbnail: vi.fn(async (_app: unknown, tokens: { imagePath: string }[]) => `data:image/png;base64,${btoa(tokens.map((token) => token.imagePath).join(' '))}`),
}));

/**
 * A GM's hand edit left an entry in an encounter's record file that is no token reference (a
 * `null`), and one that names only its art. The encounter shows with every entry that can place a
 * token, and nothing else breaks.
 */

const COLLECTION = AssetService.defaultCollectionId();
const GOBLIN = 'atlas-vtt/assets/goblin.webp';
const WOLF = 'atlas-vtt/assets/wolf.webp';
const BAT = 'atlas-vtt/assets/bat.webp';
const CACHE = 'atlas-vtt/.atlas-data/assets-metadata.json';

let vault: InMemoryApp;
/** The vault's files as the GM left them, before Atlas started on them. */
let edited: Record<string, string>;
let warn: ReturnType<typeof vi.spyOn>;
let assets: AssetService;
let camp: EncounterAsset;
let campFile: string;

async function start(on: InMemoryApp = vault): Promise<void> {
  AssetService.resetInstance();
  assets = AssetService.getInstance(on.app);
  await assets.initialize();
}

const token = (name: string, imagePath: string): Promise<Asset> => assets.addTokenAsset({ name, imagePath, collection: COLLECTION, tags: [] });
const ref = (asset: Asset): EncounterAsset['tokens'][number] => ({ id: asset.id, name: asset.name, imagePath: asset.type === 'token' ? asset.imagePath : '', size: 1 });

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vault = createInMemoryApp({ files: { [GOBLIN]: 'GOBLIN', [WOLF]: 'WOLF', [BAT]: 'BAT' } });
  vault.app.workspace.revealLeaf = vi.fn(async () => undefined);
  ui.app = vault.app;
  await start();
  const goblin = await token('Goblin', GOBLIN);
  const wolf = await token('Wolf', WOLF);
  camp = (await storeEncounter(vault.app, assets, COLLECTION, [ref(goblin), ref(wolf)], 'Camp'))!;
  await storeEncounter(vault.app, assets, COLLECTION, [ref(wolf)], 'Den');
  campFile = [...vault.files.keys()].find((path) => path.endsWith(`/${camp.id}.json`))!;
  // With Obsidian closed, the GM puts `null` before the first reference and the bat's art between the two.
  const file = JSON.parse(vault.files.get(campFile)!) as { tokens: unknown[] };
  file.tokens = [null, file.tokens[0], { imagePath: BAT }, file.tokens[1]];
  await vault.app.vault.adapter.write(campFile, JSON.stringify(file, null, 2));
  edited = Object.fromEntries(vault.files);
  warn.mockClear();
  await start();
});

const artOf = (entries: ReadonlyArray<{ imagePath: string }>): string[] => entries.map((entry) => entry.imagePath);

/** The cards of the Encounters tab, once loaded. */
async function encounterCards(): Promise<EncounterCard[]> {
  const { result } = renderHook(() => useAssetData('encounters', COLLECTION, true));
  await waitFor(() => expect(result.current.assetsLoading).toBe(false));
  expect(result.current.assetsFailed).toBe(false);
  return result.current.assets.filter((asset): asset is EncounterCard => asset.type === 'encounters');
}

const campCard = async (): Promise<EncounterCard> => (await encounterCards()).find((card) => card.id === camp.id)!;

it('lists every encounter of the tab, the damaged one with every entry that can place a token', async () => {
  const cards = await encounterCards();

  expect(cards.map((card) => [card.name, artOf(card.tokens)]).sort()).toEqual([['Camp', [GOBLIN, BAT, WOLF]], ['Den', [WOLF]]]);
});

it('names the file once in the console for the entry it leaves out', async () => {
  const naming = warn.mock.calls.filter((call) => call.some((part) => String(part).includes(campFile)));

  expect(naming).toHaveLength(1);
});

it('holds after a start, on this device and on one without a cache, every entry that can place a token, in its order, written the same', async () => {
  const here = vault.files.get(campFile)!;
  const second = createInMemoryApp({ files: Object.fromEntries(Object.entries(edited).filter(([path]) => !path.includes('/.atlas-data/'))) });
  await start(second);

  const written = JSON.parse(here) as { tokens: Array<{ imagePath: string }> };
  expect(artOf(written.tokens)).toEqual([GOBLIN, BAT, WOLF]);
  expect(second.files.get(campFile)).toBe(here);
});

it('shows a file without a record, as an older version wrote it, with every entry that can place a token, also on a device without a cache', async () => {
  const { [RECORD_KEY]: _record, ...payload } = JSON.parse(edited[campFile]!) as Record<string, unknown>;
  await vault.app.vault.adapter.write(campFile, JSON.stringify(payload, null, 2));
  const second = createInMemoryApp({ files: Object.fromEntries([...vault.files].filter(([path]) => !path.includes('/.atlas-data/'))) });
  await start();

  expect(artOf((await campCard()).tokens)).toEqual([GOBLIN, BAT, WOLF]);

  ui.app = second.app;
  await start(second);

  expect(artOf((await campCard()).tokens)).toEqual([GOBLIN, BAT, WOLF]);
});

it('shows it with the references it holds in a vault an older version took the file in already', async () => {
  const cache = JSON.parse(vault.files.get(CACHE)!) as { assets: Record<string, { tokens: unknown[]; data: { tokens: unknown[] } }> };
  const cached = cache.assets[camp.id]!;
  cached.tokens = [null, ...cached.tokens];
  cached.data.tokens = [null, ...cached.data.tokens];
  await vault.app.vault.adapter.write(CACHE, JSON.stringify(cache));
  await start();

  const card = await campCard();

  expect(artOf(card.tokens)).toEqual([GOBLIN, BAT, WOLF]);
});

it('shows it with the references it holds where an older version cached them only in its data, and a save keeps them', async () => {
  const cache = JSON.parse(vault.files.get(CACHE)!) as { assets: Record<string, { tokens?: unknown[]; data: { tokens: unknown[] } }> };
  const cached = cache.assets[camp.id]!;
  delete cached.tokens;
  cached.data.tokens = [null, ...cached.data.tokens];
  await vault.app.vault.adapter.write(CACHE, JSON.stringify(cache));
  await start();

  expect(artOf((await campCard()).tokens)).toEqual([GOBLIN, BAT, WOLF]);

  await assets.updateAsset(camp.id, { name: 'Camp by the river' });
  const second = createInMemoryApp({ files: Object.fromEntries([...vault.files].filter(([path]) => !path.includes('/.atlas-data/'))) });
  ui.app = second.app;
  await start(second);

  expect(artOf((await campCard()).tokens)).toEqual([GOBLIN, BAT, WOLF]);
});

it('opens it in the builder with its references, and saving it there keeps them', async () => {
  const card = await campCard();
  const { result } = renderHook(() => useEncounterDraft(vault.app, assets, COLLECTION, card, { all: [], loading: false }));
  await waitFor(() => expect(result.current.picks.map((pick) => pick.token.imagePath)).toEqual([GOBLIN, BAT, WOLF]));

  await act(async () => {
    expect(await result.current.save()).toBe(true);
  });

  const file = JSON.parse(vault.files.get(campFile)!) as { tokens: Array<{ imagePath: string }> };
  expect(artOf(file.tokens)).toEqual([GOBLIN, BAT, WOLF]);
});

it('places the tokens it holds on a map', async () => {
  const spawned: Array<{ imagePath?: string }> = [];
  const view = {
    leaf: {},
    serviceManager: { getRendererService: () => ({ getViewport: () => ({ screenWidth: 800, screenHeight: 600, toWorld: (p: unknown) => p, scale: { x: 1 } }), getGridSystem: () => null, getRenderer: () => null }) },
    getStore: () => ({ getState: () => ({ mapPath: 'Maps/Cave.atlasmap', isMapLoading: false, setSelection: () => undefined, addTokens: (tokens: Array<{ imagePath?: string }>) => tokens.map((data) => `tok_${spawned.push(data)}`) }) }),
  } as unknown as AtlasView;

  await spawnEncounterTokens({ app: vault.app, view, assetService: assets, random: Math.random }, await campCard());

  expect(spawned.map((placed) => placed.imagePath)).toEqual([GOBLIN, BAT, WOLF]);
});

it('draws its thumbnail from the tokens it holds', async () => {
  await redrawEncounterThumbnail(vault.app, assets, camp.id);

  const record = await assets.getAssetById(camp.id);
  const thumbnail = encounterThumbnailPath(record?.type === 'encounter' ? record.thumbnailUrl : undefined);
  expect(thumbnail && vault.files.get(thumbnail)).toBe(`${GOBLIN} ${BAT} ${WOLF}`);
});

it('exports its collection with the art of the tokens it holds', async () => {
  const preview = await prepareCollectionExport(vault.app, assets, COLLECTION);

  expect(preview.files.map((file) => file.vaultPath)).toEqual(expect.arrayContaining([GOBLIN, BAT, WOLF]));
  expect(preview.assets.map((asset) => asset.name)).toEqual(expect.arrayContaining(['Camp', 'Den']));
});
