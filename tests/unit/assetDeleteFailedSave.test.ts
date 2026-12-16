import { beforeEach, describe, expect, it } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { createInMemoryApp, interceptWrites, type InMemoryApp } from '../mocks/inMemoryVault';

/**
 * A delete whose save of the index fails has not happened: the toast says it failed, so the
 * record, the art and its thumbnail are still in the vault and the index still names the asset.
 */

const GOBLIN = 'atlas-vtt/assets/goblin.webp';
const GOBLIN_THUMB = 'atlas-vtt/assets/thumbnails/goblin.webp';

let vault: InMemoryApp;
let assets: AssetService;

beforeEach(async () => {
  vault = createInMemoryApp({ files: { [GOBLIN]: 'GOBLIN', [GOBLIN_THUMB]: 'THUMB' } });
  AssetService.resetInstance();
  assets = AssetService.getInstance(vault.app);
  await assets.initialize();
});

/** The index file cannot be written from now on, as when its folder is read-only. */
const failIndexSaves = (): void => {
  interceptWrites(vault.app.vault.adapter, 'write', (path) => {
    if (path.endsWith('assets-metadata.json')) throw new Error('EACCES: permission denied');
  });
};

const vaultFiles = (): string[] => [...vault.files.keys()].sort();

describe('a delete whose index save fails', () => {
  it('leaves the token, its art and its thumbnail where they were', async () => {
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, thumbnailPath: GOBLIN_THUMB, collection: AssetService.defaultCollectionId(), tags: [] });
    const before = vaultFiles();
    failIndexSaves();

    await expect(assets.deleteAssets([goblin.id])).rejects.toThrow('EACCES');

    expect(vaultFiles()).toEqual(before);
    expect(await assets.getAssetById(goblin.id)).toMatchObject({ name: 'Goblin', imagePath: GOBLIN });
  });

  it('leaves a deleted collection, its folder and its tokens where they were', async () => {
    await assets.createCollection('Fen');
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, thumbnailPath: GOBLIN_THUMB, collection: 'Fen', tags: [] });
    const before = vaultFiles();
    failIndexSaves();

    await expect(assets.deleteCollection('Fen')).rejects.toThrow('EACCES');

    expect(vaultFiles()).toEqual(before);
    expect(await assets.getAssetById(goblin.id)).toMatchObject({ name: 'Goblin', collection: 'Fen' });
    expect((await assets.getCollections()).map((collection) => collection.id)).toContain('Fen');
  });

  it('leaves an empty collection and its folder where they were', async () => {
    await assets.createCollection('Fen');
    const before = vaultFiles();
    failIndexSaves();

    await expect(assets.deleteCollection('Fen')).rejects.toThrow('EACCES');

    expect(vaultFiles()).toEqual(before);
    expect((await assets.getCollections()).map((collection) => collection.id)).toContain('Fen');
  });
});
