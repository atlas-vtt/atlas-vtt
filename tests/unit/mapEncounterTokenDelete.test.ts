// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { storeEncounter } from '../../src/app/encounters/encounterSaveService';
import { saveMapTokensAsEncounter } from '../../src/app/encounters/saveMapTokensAsEncounter';
import { AssetService, type Asset, type EncounterAsset, type EncounterTokenRef } from '../../src/app/services/AssetService';
import { carryOutAssetDelete, planAssetDelete } from '../../src/app/services/assetDelete';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { deleteConfirmation } from '../../src/app/packages/components/asset-manager/utils/deleteConfirmation';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
/** The drawing alone is left out: it reads the references it is handed, as the real one does. */
vi.mock('../../src/app/encounters/encounterThumbnail', () => ({
  generateEncounterThumbnail: vi.fn(async (_app: unknown, tokens: { imagePath?: string }[]) => `data:image/png;base64,${btoa(tokens.map((token) => token.imagePath).join(' '))}`),
}));

/**
 * An encounter saved from the map holds one reference per placed token. A token delete finds it as
 * it finds one made in the asset manager: the confirmation names it, the token leaves it, and an
 * encounter it leaves empty goes.
 */

const GOBLIN = 'atlas-vtt/assets/goblin.webp';
const ORC = 'atlas-vtt/assets/orc.webp';
const WOLF = 'atlas-vtt/assets/wolf.webp';

let vault: InMemoryApp;
let assets: AssetService;

beforeEach(async () => {
  vault = createInMemoryApp({ files: { [GOBLIN]: 'GOBLIN', [ORC]: 'ORC', [WOLF]: 'WOLF' } });
  AssetService.resetInstance();
  assets = AssetService.getInstance(vault.app);
  await assets.initialize();
});

afterEach(() => {
  document.body.empty();
});

const token = (name: string, imagePath: string): Promise<Asset> =>
  assets.addTokenAsset({ name, imagePath, collection: AssetService.defaultCollectionId(), tags: [] });

/** Places `placements` on an open scene, selects them all and saves them as the encounter `name`, as the token menu does. */
async function saveFromMap(name: string, placements: { id: string; imagePath: string; assetId?: string }[], mapPath?: string): Promise<EncounterAsset> {
  const store = createViewAtlasStore(vault.app, `map-encounter-${Math.random()}`);
  store.setState({ persistenceEnabled: false, mapLoaded: true, ...(mapPath !== undefined && { mapPath }) });
  store.getState().addTokens(placements.map((placement) => ({ ...placement, kind: 'character', name: placement.id, x: 0, y: 0 })));
  const saving = saveMapTokensAsEncounter(vault.app, store, null, placements.map((placement) => placement.id));
  await vi.waitFor(() => expect(document.querySelector('.atlas-encounter-save-input')).not.toBeNull());
  const input = document.querySelector<HTMLInputElement>('.atlas-encounter-save-input')!;
  input.value = name;
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await saving;
  return (await assets.getAssets(undefined, 'encounter')).find((encounter) => encounter.name === name) as EncounterAsset;
}

/** An encounter as an Atlas before this one saved it from the map, with its description and thumbnail: each reference under its placement's id. */
const storedFromMap = async (name: string, refs: { id: string; imagePath: string; assetId?: string }[], collection = AssetService.defaultCollectionId()): Promise<EncounterAsset> => (await storeEncounter(
  vault.app, assets, collection,
  refs.map(({ id, imagePath, assetId }): EncounterTokenRef => ({
    id, name: id, imagePath, size: 1, state: { kind: 'character', name: id, imagePath, ...(assetId !== undefined && { assetId }) },
  })),
  name,
))!;

const refsOf = async (encounter: Asset): Promise<string[] | null> => {
  const stored = await assets.getAssetById(encounter.id);
  return stored?.type === 'encounter' ? stored.tokens.map((ref) => ref.id) : null;
};

async function remove(asset: Asset): Promise<string[]> {
  const plan = await planAssetDelete(vault.app, assets, [asset.id]);
  await carryOutAssetDelete(vault.app, assets, plan);
  return [deleteConfirmation(plan).message].flat();
}

it('an encounter saved from the map names the library token each placement came from', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const orc = await token('Orc', ORC);

  const ambush = await saveFromMap('Ambush', [
    { id: 'tok_a', imagePath: GOBLIN, assetId: goblin.id },
    { id: 'tok_b', imagePath: GOBLIN, assetId: goblin.id },
    { id: 'tok_c', imagePath: ORC },
    { id: 'tok_d', imagePath: WOLF },
  ]);

  expect((await refsOf(ambush))!.sort()).toEqual([goblin.id, goblin.id, orc.id, 'tok_d'].sort());
});

it('a token delete names an encounter saved from the map, takes the token out of it, and one it leaves empty goes', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const wolf = await token('Wolf', WOLF);
  const ambush = await saveFromMap('Ambush', [{ id: 'tok_a', imagePath: GOBLIN, assetId: goblin.id }]);
  const camp = await saveFromMap('Camp', [{ id: 'tok_b', imagePath: GOBLIN, assetId: goblin.id }, { id: 'tok_c', imagePath: WOLF, assetId: wolf.id }]);

  const message = await remove(goblin);

  expect(message).toEqual([
    'It goes to the trash.',
    'The token’s art file goes with it.',
    'Used in 2 encounters: “Ambush”, “Camp”. The token will be removed from them.',
    '“Ambush” would be left empty and will be deleted too.',
  ]);
  expect(await refsOf(ambush)).toBeNull();
  expect(await refsOf(camp)).toEqual([wolf.id]);
});

it('a token delete finds the encounters stored under placement ids by their art going', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const ambush = await storedFromMap('Ambush', [{ id: 'tok_a', imagePath: GOBLIN, assetId: goblin.id }]);
  const camp = await storedFromMap('Camp', [{ id: 'tok_b', imagePath: GOBLIN }, { id: 'tok_c', imagePath: WOLF }]);

  const message = await remove(goblin);

  expect(message).toContain('Used in 2 encounters: “Ambush”, “Camp”. The token will be removed from them.');
  expect(await refsOf(ambush)).toBeNull();
  expect(await refsOf(camp)).toEqual(['tok_c']);
});

it('a reference that names a library token leaves with that token, though a token that stays shows its art', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const chief = await token('Goblin chief', GOBLIN);
  const refs = [goblin, chief].map((asset): EncounterTokenRef => ({ id: asset.id, name: asset.name, imagePath: GOBLIN, size: 1 }));
  const camp = (await storeEncounter(vault.app, assets, AssetService.defaultCollectionId(), refs, 'Camp'))!;

  const message = await remove(goblin);

  expect(message).toEqual(['It goes to the trash.', 'Used in 1 encounter: “Camp”. The token will be removed from it.']);
  expect(await refsOf(camp)).toEqual([chief.id]);
  expect(vault.files.has(GOBLIN)).toBe(true);
});

it('a reference stored under a placement id stays while a token that stays shows its art, whatever token its placement came from', async () => {
  const goblin = await token('Goblin', GOBLIN);
  await token('Goblin chief', GOBLIN);
  const camp = await storedFromMap('Camp', [{ id: 'tok_b', imagePath: GOBLIN }, { id: 'tok_c', imagePath: GOBLIN, assetId: goblin.id }]);

  const message = await remove(goblin);

  expect(message).toEqual(['It goes to the trash.']);
  expect(await refsOf(camp)).toEqual(['tok_b', 'tok_c']);
  expect(vault.files.has(GOBLIN)).toBe(true);
});

it('an encounter saved from a copied collection\'s map names the copy\'s token, and deleting the original keeps every reference the copy stands behind', async () => {
  await assets.createCollection('Fen');
  await assets.createCollection('Fen copy');
  const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, collection: 'Fen', tags: [] });
  const copied = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, collection: 'Fen copy', tags: [] });
  // The copy's scenes still name the original's token, as nothing rewrites a placement's assetId.
  const ambush = await saveFromMap('Ambush', [{ id: 'tok_a', imagePath: GOBLIN, assetId: goblin.id }], 'atlas-vtt/collections/Fen copy/scenes/Lair.atlasmap');
  const camp = await storedFromMap('Camp', [{ id: 'tok_b', imagePath: GOBLIN, assetId: goblin.id }], 'Fen copy');
  expect(await refsOf(ambush)).toEqual([copied.id]);

  await remove(goblin);

  expect(await refsOf(ambush)).toEqual([copied.id]);
  expect(await refsOf(camp)).toEqual(['tok_b']);
  expect(vault.files.has(GOBLIN)).toBe(true);
});

it('a reference to art that goes leaves its encounter whatever form its path is stored in', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const camp = await storedFromMap('Camp', [{ id: 'tok_a', imagePath: `/${GOBLIN}` }, { id: 'tok_b', imagePath: WOLF }]);

  await remove(goblin);

  expect(await refsOf(camp)).toEqual(['tok_b']);
});

it('a reference that names a library token stays while that token stays, though its art goes', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const orc = await token('Orc', ORC);
  const camp = await storedFromMap('Camp', [{ id: orc.id, imagePath: GOBLIN }, { id: 'tok_b', imagePath: WOLF }]);

  await remove(goblin);

  expect(await refsOf(camp)).toEqual([orc.id, 'tok_b']);
});

it('an encounter saved from the map keeps the name a placement had when its library token is renamed', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const ambush = await saveFromMap('Ambush', [{ id: 'Grak', imagePath: GOBLIN, assetId: goblin.id }]);

  await assets.updateAsset(goblin.id, { name: 'Goblin boss' });

  const stored = await assets.getAssetById(ambush.id);
  expect(stored?.type === 'encounter' ? stored.tokens.map((ref) => [ref.id, ref.name]) : null).toEqual([[goblin.id, 'Grak']]);
});

it('a token delete passes over an entry of a damaged encounter that is no reference', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const wolf = await token('Wolf', WOLF);
  const refs = [goblin, wolf].map((asset): EncounterTokenRef => ({ id: asset.id, name: asset.name, imagePath: asset.type === 'token' ? asset.imagePath : '', size: 1 }));
  const camp = (await storeEncounter(vault.app, assets, AssetService.defaultCollectionId(), refs, 'Camp'))!;
  // Damaged after it was stored, as a broken sync or a hand edit can.
  const damaged = [null, ...camp.tokens] as unknown as EncounterTokenRef[];
  await assets.updateAsset(camp.id, { tokens: damaged, data: { ...camp.data, tokens: damaged } });

  const message = await remove(goblin);

  expect(message).toContain('Used in 1 encounter: “Camp”. The token will be removed from it.');
  const stored = await assets.getAssetById(camp.id);
  expect(stored?.type === 'encounter' ? stored.tokens.map((ref) => ref?.id ?? null) : undefined).toEqual([null, wolf.id]);
});
