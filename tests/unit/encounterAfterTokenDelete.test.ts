// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { storeEncounter } from '../../src/app/encounters/encounterSaveService';
import { encounterThumbnailPath } from '../../src/app/encounters/encounterThumbnailFile';
import { AssetService, type Asset, type EncounterAsset } from '../../src/app/services/AssetService';
import { carryOutAssetDelete, carryOutCollectionDelete, planAssetDelete, planCollectionDelete } from '../../src/app/services/assetDelete';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

/** The drawing alone is left out: a thumbnail's bytes name the art it was drawn from. */
vi.mock('../../src/app/encounters/encounterThumbnail', () => ({
  generateEncounterThumbnail: vi.fn(async (_app: unknown, tokens: { imagePath?: string }[]) => `data:image/png;base64,${btoa(tokens.map((token) => token.imagePath).join(' '))}`),
}));

/**
 * When a delete takes a token out of an encounter that stays, what is stored about the encounter
 * agrees with what it holds, as after editing it: its description counts the tokens it keeps,
 * unless the GM wrote their own, and its thumbnail shows them.
 */

const GOBLIN = 'atlas-vtt/assets/goblin.webp';
const WOLF = 'atlas-vtt/assets/wolf.webp';

let vault: InMemoryApp;
let assets: AssetService;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_000 });
  vault = createInMemoryApp({ files: { [GOBLIN]: 'GOBLIN', [WOLF]: 'WOLF' } });
  AssetService.resetInstance();
  assets = AssetService.getInstance(vault.app);
  await assets.initialize();
});

afterEach(() => {
  vi.useRealTimers();
});

const token = (name: string, imagePath: string): Promise<Asset> =>
  assets.addTokenAsset({ name, imagePath, collection: AssetService.defaultCollectionId(), tags: [] });
const ref = (asset: Asset): EncounterAsset['tokens'][number] => ({ id: asset.id, name: asset.name, imagePath: asset.type === 'token' ? asset.imagePath : '', size: 1 });

/** An encounter of `tokens` saved as the asset manager saves one, drawn at a later moment than the one before. */
async function encounter(name: string, tokens: Asset[]): Promise<EncounterAsset> {
  vi.advanceTimersByTime(1_000);
  return (await storeEncounter(vault.app, assets, AssetService.defaultCollectionId(), tokens.map(ref), name))!;
}

async function stored(id: string): Promise<{ description: string | undefined; thumbnail: string | null; drawnFrom: string | null }> {
  const record = await assets.getAssetById(id);
  if (record?.type !== 'encounter') throw new Error(`No encounter ${id}`);
  const thumbnail = encounterThumbnailPath(record.thumbnailUrl);
  return { description: record.data?.description, thumbnail, drawnFrom: (thumbnail !== null && vault.files.get(thumbnail)) || null };
}

async function remove(asset: Asset): Promise<void> {
  vi.advanceTimersByTime(1_000);
  await carryOutAssetDelete(vault.app, assets, await planAssetDelete(vault.app, assets, [asset.id]));
}

it('an encounter a token left says how many tokens it holds now and shows those in its thumbnail', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const wolf = await token('Wolf', WOLF);
  const camp = await encounter('Camp', [goblin, wolf]);
  const before = await stored(camp.id);
  expect(before).toMatchObject({ description: 'Encounter with 2 tokens', drawnFrom: `${GOBLIN} ${WOLF}` });

  await remove(goblin);

  await vi.waitFor(async () => expect(await stored(camp.id)).toMatchObject({ description: 'Encounter with 1 token', drawnFrom: WOLF }));
  expect(vault.files.has(before.thumbnail!)).toBe(false);
});

it('keeps a description the GM wrote', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const wolf = await token('Wolf', WOLF);
  const camp = await encounter('Camp', [goblin, wolf]);
  await assets.updateAsset(camp.id, { data: { ...camp.data, description: 'Wolves guard the goblin camp' } });

  await remove(goblin);

  await vi.waitFor(async () => expect(await stored(camp.id)).toMatchObject({ description: 'Wolves guard the goblin camp', drawnFrom: WOLF }));
});

it('keeps a thumbnail another encounter also shows', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const wolf = await token('Wolf', WOLF);
  const camp = await encounter('Camp', [goblin, wolf]);
  const copy = await assets.createEncounter({ name: 'Camp copy', collection: AssetService.defaultCollectionId(), tags: [], tokens: [ref(wolf)], thumbnailUrl: camp.thumbnailUrl!, data: {} });
  const shared = (await stored(camp.id)).thumbnail!;

  await remove(goblin);

  await vi.waitFor(async () => expect((await stored(camp.id)).drawnFrom).toBe(WOLF));
  expect((await stored(copy.id)).thumbnail).toBe(shared);
  expect(vault.files.has(shared)).toBe(true);
});

it('draws anew every encounter a token left, however many draw in one moment', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const wolf = await token('Wolf', WOLF);
  const camp = await encounter('Camp', [goblin, wolf]);
  const den = await encounter('Den', [goblin, wolf]);

  await remove(goblin);

  await vi.waitFor(async () => expect([(await stored(camp.id)).drawnFrom, (await stored(den.id)).drawnFrom]).toEqual([WOLF, WOLF]));
  expect((await stored(camp.id)).thumbnail).not.toBe((await stored(den.id)).thumbnail);
});

it('draws anew an encounter made while the confirmation was open', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const wolf = await token('Wolf', WOLF);
  const plan = await planAssetDelete(vault.app, assets, [goblin.id]);
  const camp = await encounter('Camp', [goblin, wolf]);

  await carryOutAssetDelete(vault.app, assets, plan);

  await vi.waitFor(async () => expect(await stored(camp.id)).toMatchObject({ description: 'Encounter with 1 token', drawnFrom: WOLF }));
});

const refIds = async (id: string): Promise<(string | null)[]> => {
  const record = await assets.getAssetById(id);
  return record?.type === 'encounter' ? record.tokens.map((entry) => entry?.id ?? null) : [];
};

/** Damages a stored encounter as a broken sync or a hand edit can: an entry of its tokens that is no reference. */
async function damage(encounter: EncounterAsset): Promise<void> {
  const tokens = [null, ...encounter.tokens] as unknown as EncounterAsset['tokens'];
  await assets.updateAsset(encounter.id, { tokens, data: { ...encounter.data, tokens } });
}

it('passes over an entry of a damaged encounter that is no reference: the delete goes through and every encounter it left is drawn anew', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const wolf = await token('Wolf', WOLF);
  const den = await encounter('Den', [goblin, wolf]);
  const camp = await encounter('Camp', [goblin, wolf]);
  await damage(camp);

  await remove(goblin);

  expect(vault.files.has(GOBLIN)).toBe(false);
  expect([await refIds(den.id), await refIds(camp.id)]).toEqual([[wolf.id], [null, wolf.id]]);
  await vi.waitFor(async () => expect([await stored(den.id), await stored(camp.id)]).toMatchObject([
    { description: 'Encounter with 1 token', drawnFrom: WOLF },
    { description: 'Encounter with 1 token', drawnFrom: WOLF },
  ]));
});

it('draws the next encounter anew when one cannot be', async () => {
  const goblin = await token('Goblin', GOBLIN);
  const wolf = await token('Wolf', WOLF);
  const camp = await encounter('Camp', [goblin, wolf]);
  const den = await encounter('Den', [goblin, wolf]);
  const held = (await stored(camp.id)).thumbnail!;
  const trash = vault.app.fileManager.trashFile.bind(vault.app.fileManager);
  vault.app.fileManager.trashFile = vi.fn(async (file) => {
    if (file.path === held) throw new Error('EBUSY: resource busy or locked');
    await trash(file);
  });
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  await remove(goblin);

  await vi.waitFor(async () => expect((await stored(den.id)).drawnFrom).toBe(WOLF));
  expect(errors).toHaveBeenCalled();
});

it('draws anew an encounter a collection delete took tokens out of, though the collection\'s folder could not be trashed', async () => {
  await assets.createCollection('Fen');
  const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, collection: 'Fen', tags: [] });
  const wolf = await token('Wolf', WOLF);
  const camp = await encounter('Camp', [goblin, wolf]);
  const trash = vault.app.fileManager.trashFile.bind(vault.app.fileManager);
  vault.app.fileManager.trashFile = vi.fn(async (file) => {
    if (file.path === 'atlas-vtt/collections/Fen') throw new Error('EBUSY: resource busy or locked');
    await trash(file);
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.advanceTimersByTime(1_000);

  await expect(carryOutCollectionDelete(vault.app, assets, ['Fen'], await planCollectionDelete(vault.app, assets, ['Fen']))).rejects.toThrow('Fen');

  await vi.waitFor(async () => expect(await stored(camp.id)).toMatchObject({ description: 'Encounter with 1 token', drawnFrom: WOLF }));
});
