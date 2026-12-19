// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { createInMemoryApp, interceptWrites, type InMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));

/**
 * A save that failed is put back. The console says that putting it back failed too, unless both
 * failed on the cache alone: then the failed save's own error says all there is.
 */

const CACHE = 'atlas-vtt/.atlas-data/assets-metadata.json';
const GOBLIN = 'atlas-vtt/assets/goblin.webp';
const WOLF = 'atlas-vtt/assets/wolf.webp';
const NOT_PUT_BACK = 'Could not put the library files back';

let vault: InMemoryApp;
let assets: AssetService;
let logged: string[];

beforeEach(async () => {
  vault = createInMemoryApp({ files: { [GOBLIN]: 'GOBLIN', [WOLF]: 'WOLF' }, folders: ['atlas-vtt/collections'] });
  AssetService.resetInstance();
  assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.reconcileWithVault();
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((message: unknown) => { logged.push(String(message)); });
});

/** Writes of the cache fail as `fails` says, call by call; any further write goes through. */
const cacheWrites = (...fails: boolean[]): void => {
  interceptWrites(vault.app.vault.adapter, 'write', (path) => {
    if (path.startsWith(CACHE) && fails.shift()) throw new Error('EACCES: permission denied');
  });
};

describe('a roll-back', () => {
  it('that cannot put an encounter file back is reported, also while the cache cannot be written', async () => {
    const collection = AssetService.defaultCollectionId();
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, collection, tags: [] });
    const wolf = await assets.addTokenAsset({ name: 'Wolf', imagePath: WOLF, collection, tags: [] });
    await assets.createEncounter({
      name: 'Camp', collection, tags: [], data: {},
      tokens: [goblin, wolf].map((token) => ({ id: token.id, name: token.name, imagePath: token.imagePath, size: 1 })),
    });
    cacheWrites(true, true);
    // The delete takes the goblin out of the encounter's file; putting it back in fails.
    const process = vi.mocked(vault.app.vault.process);
    const original = process.getMockImplementation()!;
    let encounterWrites = 0;
    process.mockImplementation(async (file, edit) => {
      if (file.path.includes('/encounters/') && ++encounterWrites > 1) throw new Error('EBUSY: resource busy');
      return original(file, edit);
    });

    await expect(assets.deleteAssets([goblin.id])).rejects.toThrow('EACCES');

    expect(logged.filter((message) => message.includes(NOT_PUT_BACK))).toHaveLength(1);
  });

  it('of a registration says the same whatever another save did while the registration was checked', async () => {
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, collection: AssetService.defaultCollectionId(), tags: [] });
    // The registration's save and its roll-back fail on the cache alone; the save of the goblin's tags between them goes through.
    cacheWrites(true, false, true);
    const read = vi.mocked(vault.app.vault.adapter.read);
    const original = read.getMockImplementation()!;
    read.mockImplementation(async (path) => {
      const content = await original(path);
      if (path.startsWith(CACHE)) await assets.updateAsset(goblin.id, { tags: ['cave'] });
      return content;
    });

    await expect(assets.addTokenAsset({ name: 'Wolf', imagePath: WOLF, collection: AssetService.defaultCollectionId(), tags: [] })).rejects.toThrow('EACCES');

    expect(logged.filter((message) => message.includes(NOT_PUT_BACK))).toEqual([]);
  });
});
