// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AtlasView } from '../../src/app/atlas-view';
import { AssetService } from '../../src/app/services/AssetService';
import { carryOutAssetDelete, carryOutCollectionDelete, planAssetDelete, planCollectionDelete } from '../../src/app/services/assetDelete';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { createInMemoryApp, interceptWrites, type InMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));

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
    if (path.includes('assets-metadata.json')) throw new Error('EACCES: permission denied');
  });
};

const vaultFiles = (): string[] => [...vault.files.keys()].sort();

/** The paths handed to the system trash from now on. */
const recordTrash = (): string[] => {
  const trashed: string[] = [];
  const trash = vault.app.fileManager.trashFile.bind(vault.app.fileManager);
  vault.app.fileManager.trashFile = vi.fn(async (file) => {
    trashed.push(file.path);
    await trash(file);
  });
  return trashed;
};

const OPEN = 'open.atlasmap';
const CLOSED = 'closed.atlasmap';
const sceneFile = (tokens: unknown): string => JSON.stringify({ version: 4, state: { objects: { tokens } } });
const placedImages = (path: string): string[] => Object.values(JSON.parse(vault.files.get(path)!).state.objects.tokens as Record<string, { imagePath: string }>)
  .map((placement) => placement.imagePath);

/** A goblin placed on a closed scene and on an open one, where the GM placed it and then moved it. */
function placeGoblin(): ViewAtlasStore {
  const store = createViewAtlasStore(vault.app, `failed-delete-${Math.random()}`);
  store.setState({ persistenceEnabled: false, mapLoaded: true, mapPath: OPEN });
  store.getState().addTokens([{ id: 'goblin', x: 0, y: 0, imagePath: GOBLIN }]);
  store.getState().setTokenPositions([{ id: 'goblin', x: 70, y: 0 }]);
  vault.files.set(OPEN, sceneFile(store.getState().objects.tokens));
  vault.files.set(CLOSED, sceneFile({ goblin: { id: 'goblin', x: 0, y: 0, imagePath: GOBLIN } }));
  const view = Object.setPrototypeOf({ store, file: { path: OPEN }, temporalCache: new Map(), saveMap: async () => {} }, AtlasView.prototype) as AtlasView;
  vi.mocked(vault.app.workspace.getLeavesOfType).mockReturnValue([{ view } as never]);
  return store;
}

type Step = { before: { objects?: unknown }; after: { objects?: unknown } };
const positions = (objects: unknown): string[] => Object.values((objects as { tokens?: Record<string, { id: string; x: number }> } | undefined)?.tokens ?? {})
  .map((token) => `${token.id}@${token.x}`);
const steps = (history: readonly Step[]): string[][][] => history.map(({ before, after }) => [positions(before.objects), positions(after.objects)]);

/** The scenes as a user sees them: what each file places, what the open one shows, and the steps undo and redo walk through. */
function scenes(store: ViewAtlasStore): unknown {
  const { pastStates, futureStates } = store.temporal.getState();
  return {
    open: placedImages(OPEN), closed: placedImages(CLOSED), shown: positions(store.getState().objects),
    undo: steps(pastStates as Step[]), redo: steps(futureStates as Step[]),
  };
}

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

  it('puts nothing in the system trash, and only its error says it failed', async () => {
    await assets.createCollection('Fen');
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, thumbnailPath: GOBLIN_THUMB, collection: AssetService.defaultCollectionId(), tags: [] });
    await assets.addTokenAsset({ name: 'Wolf', imagePath: GOBLIN, collection: 'Fen', tags: [] });
    const trashed = recordTrash();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    failIndexSaves();

    await expect(assets.deleteAssets([goblin.id])).rejects.toThrow('EACCES');
    await expect(assets.deleteCollection('Fen')).rejects.toThrow('EACCES');

    expect(trashed).toEqual([]);
    expect(logged.mock.calls.map(([message]) => String(message))).toEqual([]);
  });

  it('leaves the placements of the token in every scene and in the history of an open one', async () => {
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, thumbnailPath: GOBLIN_THUMB, collection: AssetService.defaultCollectionId(), tags: [] });
    const store = placeGoblin();
    const plan = await planAssetDelete(vault.app, assets, [goblin.id]);
    const before = scenes(store);
    failIndexSaves();

    await expect(carryOutAssetDelete(vault.app, assets, plan)).rejects.toThrow('EACCES');

    expect(scenes(store)).toEqual(before);
  });

  it('leaves the placements of a deleted collection\'s token in every scene and in the history of an open one', async () => {
    await assets.createCollection('Fen');
    await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, thumbnailPath: GOBLIN_THUMB, collection: 'Fen', tags: [] });
    const store = placeGoblin();
    const plan = await planCollectionDelete(vault.app, assets, ['Fen']);
    const before = scenes(store);
    failIndexSaves();

    await expect(carryOutCollectionDelete(vault.app, assets, ['Fen'], plan)).rejects.toThrow('EACCES');

    expect(scenes(store)).toEqual(before);
  });
});

describe('a delete of a token whose art another keeps, whose index save fails', () => {
  it('writes the deleted token\'s look onto no placement, in no scene file and on no open map', async () => {
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, collection: AssetService.defaultCollectionId(), tags: [], look: { ring: 'atlas:oak', colour: '#aa0000' } });
    await assets.addTokenAsset({ name: 'Goblin archer', imagePath: GOBLIN, collection: AssetService.defaultCollectionId(), tags: [] });
    const store = placeGoblin();
    const files = { open: vault.files.get(OPEN), closed: vault.files.get(CLOSED) };
    const shown = store.getState().objects.tokens;
    const plan = await planAssetDelete(vault.app, assets, [goblin.id]);
    failIndexSaves();

    await expect(carryOutAssetDelete(vault.app, assets, plan)).rejects.toThrow('EACCES');

    expect({ open: vault.files.get(OPEN), closed: vault.files.get(CLOSED) }).toEqual(files);
    expect(store.getState().objects.tokens).toBe(shown);
  });
});

describe('a delete whose save cannot write an encounter it changes', () => {
  it('leaves the vault as it was and puts nothing in the system trash', async () => {
    vault.files.set('atlas-vtt/assets/wolf.webp', 'WOLF');
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, thumbnailPath: GOBLIN_THUMB, collection: AssetService.defaultCollectionId(), tags: [] });
    const wolf = await assets.addTokenAsset({ name: 'Wolf', imagePath: 'atlas-vtt/assets/wolf.webp', collection: AssetService.defaultCollectionId(), tags: [] });
    await assets.createEncounter({
      name: 'Camp', collection: AssetService.defaultCollectionId(), tags: [], data: {},
      tokens: [goblin, wolf].map((token) => ({ id: token.id, name: token.name, imagePath: token.imagePath, size: 1 })),
    });
    const before = vaultFiles();
    const trashed = recordTrash();
    const process = vi.mocked(vault.app.vault.process);
    const original = process.getMockImplementation()!;
    process.mockImplementation(async (file, edit) => {
      if (file.path.includes('/encounters/')) throw new Error('EACCES: permission denied');
      return original(file, edit);
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(assets.deleteAssets([goblin.id])).rejects.toThrow('library file');

    expect(trashed).toEqual([]);
    expect(vaultFiles()).toEqual(before);
    expect(await assets.getAssetById(goblin.id)).toMatchObject({ name: 'Goblin' });
  });
});

describe('a delete that fails after its save', () => {
  it('is carried through: the scenes are stripped, the art and its thumbnail go, and no error says it failed', async () => {
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, thumbnailPath: GOBLIN_THUMB, collection: AssetService.defaultCollectionId(), tags: [] });
    placeGoblin();
    const [leaf] = vault.app.workspace.getLeavesOfType('atlas-vtt-view') as unknown as { view: AtlasView }[];
    vi.spyOn(leaf!.view, 'forgetTokens').mockImplementation(() => { throw new Error('A history that cannot be read'); });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const plan = await planAssetDelete(vault.app, assets, [goblin.id]);

    await carryOutAssetDelete(vault.app, assets, plan);

    expect(await assets.getAssetById(goblin.id)).toBeNull();
    expect([GOBLIN, GOBLIN_THUMB].filter((path) => vault.files.has(path))).toEqual([]);
    expect(placedImages(CLOSED)).toEqual([]);
  });
});

/** Trashing `path` fails from now on, as for a file another program holds open. */
const failTrashOf = (path: string): void => {
  const trash = vault.app.fileManager.trashFile.bind(vault.app.fileManager);
  vault.app.fileManager.trashFile = vi.fn(async (file) => {
    if (file.path === path) throw new Error(`EBUSY: resource busy, rename '${path}'`);
    await trash(file);
  });
};

describe('a delete of several collections', () => {
  const WOLF = 'atlas-vtt/assets/wolf.webp';

  async function fenAndMoor(): Promise<string[]> {
    vault.files.set(WOLF, 'WOLF');
    await assets.createCollection('Fen');
    await assets.createCollection('Moor');
    const goblin = await assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, thumbnailPath: GOBLIN_THUMB, collection: 'Fen', tags: [] });
    const wolf = await assets.addTokenAsset({ name: 'Wolf', imagePath: WOLF, collection: 'Moor', tags: [] });
    return [goblin.id, wolf.id].sort();
  }
  const collectionIds = async (): Promise<string[]> => (await assets.getCollections()).map((collection) => collection.id).sort();
  const assetIds = async (): Promise<string[]> => (await assets.getAssets()).map((asset) => asset.id).sort();

  it('leaves every chosen collection whole when saving it fails on one of them', async () => {
    const tokens = await fenAndMoor();
    const plan = await planCollectionDelete(vault.app, assets, ['Fen', 'Moor']);
    const before = vaultFiles();
    failTrashOf('atlas-vtt/collections/Fen/collection.json');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(carryOutCollectionDelete(vault.app, assets, ['Fen', 'Moor'], plan)).rejects.toThrow('collection.json');

    expect(vaultFiles()).toEqual(before);
    expect(await collectionIds()).toEqual(['Default', 'Fen', 'Moor']);
    expect(await assetIds()).toEqual(tokens);
  });

  it('is done when a folder cannot be trashed, and says so: the folder is left over, no collection names it', async () => {
    await fenAndMoor();
    const plan = await planCollectionDelete(vault.app, assets, ['Fen', 'Moor']);
    failTrashOf('atlas-vtt/collections/Fen');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(carryOutCollectionDelete(vault.app, assets, ['Fen', 'Moor'], plan)).rejects.toThrow('Could not trash the folders of Fen');

    expect(await collectionIds()).toEqual(['Default']);
    expect(await assetIds()).toEqual([]);
    expect([GOBLIN, GOBLIN_THUMB, WOLF].filter((path) => vault.files.has(path))).toEqual([]);
    expect(vault.folders.has('atlas-vtt/collections/Fen')).toBe(true);
    expect(vault.folders.has('atlas-vtt/collections/Moor')).toBe(false);
  });
});
