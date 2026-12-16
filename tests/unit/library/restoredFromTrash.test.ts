// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetService } from '../../../src/app/services/AssetService';
import { recordFilePath } from '../../../src/app/services/library/libraryPaths';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));

/**
 * The cache on disk names only files that are still there. A file a save took away and the GM put
 * back from the system trash (or a backup, or a sync tool) is then new to this device: the next
 * start takes it in as the file says, and no save trashes or overwrites it again.
 */

const CACHE = 'atlas-vtt/.atlas-data/assets-metadata.json';
const GOBLIN = 'atlas-vtt/assets/goblin.webp';
const FEN = 'atlas-vtt/collections/Fen';

let vault: InMemoryApp;
let assets: AssetService;

beforeEach(async () => {
  vault = createInMemoryApp({ files: { [GOBLIN]: 'GOBLIN' }, folders: ['atlas-vtt/collections'] });
  AssetService.resetInstance();
  assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.reconcileWithVault();
});

/** Atlas started again on the same vault, as after closing and opening Obsidian. */
async function restart(): Promise<AssetService> {
  AssetService.resetInstance();
  const restarted = AssetService.getInstance(vault.app);
  await restarted.initialize();
  await restarted.reconcileWithVault();
  return restarted;
}

/** What lies at `paths` now, to put back later as the system trash does: the same bytes, the same time. */
const keep = (paths: readonly string[]): Map<string, string> => new Map(paths.map((path) => [path, vault.files.get(path)!]));

function putBack(kept: ReadonlyMap<string, string>): void {
  for (const [path, content] of kept) {
    for (let folder = path.slice(0, path.lastIndexOf('/')); folder; folder = folder.slice(0, Math.max(0, folder.lastIndexOf('/')))) vault.folders.add(folder);
    vault.files.set(path, content);
  }
}

/** The library files the cache on disk says this device knows, that are not in the vault. */
const knownButGone = (): string[] => Object.keys((JSON.parse(vault.files.get(CACHE)!) as { libraryState: { files: Record<string, unknown> } }).libraryState.files)
  .filter((path) => !vault.files.has(path));

describe('a file a save took away', () => {
  it('is no longer named by the cache, after a delete and after a collection rename', async () => {
    await assets.createCollection('Fen');
    await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, collection: 'Fen', tags: [] });
    const wolf = await assets.addTokenAsset({ name: 'Wolf', imagePath: GOBLIN, collection: AssetService.defaultCollectionId(), tags: [] });

    await assets.deleteAssets([wolf.id]);
    expect(knownButGone()).toEqual([]);

    await assets.renameCollection('Fen', 'Marsh');
    expect(knownButGone()).toEqual([]);
    const restarted = await restart();
    expect((await restarted.getAssets(undefined, 'token')).map((token) => [token.name, token.collection])).toEqual([['Goblin', 'Marsh']]);
  });

  it('is a deleted token put back from the trash: the next start takes it in again and leaves its file', async () => {
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, collection: AssetService.defaultCollectionId(), tags: [] });
    const record = recordFilePath(goblin)!;
    const kept = keep([record, GOBLIN]);

    await assets.deleteAssets([goblin.id]);
    putBack(kept);
    const restarted = await restart();

    expect(vault.files.get(record)).toBe(kept.get(record));
    expect(await restarted.getAssetById(goblin.id)).toMatchObject({ name: 'Goblin', imagePath: GOBLIN });
  });

  it('is a deleted collection put back from the trash: the next start takes it in as its file says and leaves the file', async () => {
    await assets.createCollection('Fen');
    await assets.updateCollectionSettings('Fen', { conditions: [{ id: 'mired', name: 'Mired' }] });
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, collection: 'Fen', tags: [] });
    const { uid } = (await assets.getCollections()).find((collection) => collection.id === 'Fen')!;
    const kept = keep([`${FEN}/collection.json`, recordFilePath(goblin)!, GOBLIN]);

    await assets.deleteCollection('Fen');
    putBack(kept);
    const restarted = await restart();

    expect(vault.files.get(`${FEN}/collection.json`)).toBe(kept.get(`${FEN}/collection.json`));
    expect((await restarted.getCollections()).find((collection) => collection.id === 'Fen')).toMatchObject({ uid, settings: { conditions: [{ id: 'mired' }] } });
    expect(await restarted.getAssetById(goblin.id)).toMatchObject({ name: 'Goblin', collection: 'Fen' });
  });
});

describe('a file a save could not take away', () => {
  it('stays named by the cache, so the next start takes it away instead of taking it in', async () => {
    // A token made of an encounter's thumbnail is no token: the vault check drops it, and its record file goes.
    const THUMBNAIL = 'atlas-vtt/assets/encounter-thumbnails/raid.png';
    vault.files.set(THUMBNAIL, 'RAID');
    const raid = await assets.addTokenAsset({ name: 'Raid', imagePath: THUMBNAIL, collection: AssetService.defaultCollectionId(), tags: [] });
    const record = recordFilePath(raid)!;
    const trash = vault.app.fileManager.trashFile.bind(vault.app.fileManager);
    vault.app.fileManager.trashFile = vi.fn(async (file) => {
      if (file.path === record) throw new Error(`EBUSY: resource busy, rename '${record}'`);
      await trash(file);
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(assets.reconcileWithVault()).rejects.toThrow('library file');
    expect(knownButGone()).toEqual([]);
    expect(Object.keys((JSON.parse(vault.files.get(CACHE)!) as { libraryState: { files: Record<string, unknown> } }).libraryState.files)).toContain(record);

    vault.app.fileManager.trashFile = vi.fn(trash);
    const restarted = await restart();
    expect(vault.files.has(record)).toBe(false);
    expect(await restarted.getAssetById(raid.id)).toBeNull();
  });
});
