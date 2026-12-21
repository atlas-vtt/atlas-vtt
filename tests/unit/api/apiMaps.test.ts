// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import { AssetService, type MapAsset, type SceneAsset } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const optimize = vi.hoisted(() => vi.fn());
const convertToken = vi.hoisted(() => vi.fn());
const prebuildMosaic = vi.hoisted(() => vi.fn());

vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({
  convertTokenArt: convertToken,
  optimizeUpload: optimize,
}));
vi.mock('../../../src/app/pixi/mosaicCanvas/prebuildMosaicCanvas', () => ({
  prebuildMosaicCanvasAt: prebuildMosaic,
}));

/** The first bytes of a 2×3 PNG: enough for Atlas to read its header. */
function png(): ArrayBuffer {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 3]);
  return bytes.buffer;
}

const blob = (text: string): Blob => new Blob([text]);

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  optimize.mockReset();
  optimize.mockImplementation(async (file: File) => ({ image: blob(`map:${file.type}`), thumbnail: blob('thumb'), preview: null }));
  prebuildMosaic.mockReset();
});

async function setup(): Promise<{
  api: AtlasApi;
  assets: AssetService;
  files: Map<string, string>;
  collection: string;
  app: ReturnType<typeof createInMemoryApp>['app'];
  unload: () => void;
}> {
  const { app, files } = createInMemoryApp();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = (await assets.createCollection('Dungeons')).id;
  let running: typeof app | null = app;
  const api = createAtlasApi(app, () => running, '1.0.0');
  return { api, assets, files, collection, app, unload: () => { running = null; } };
}

const storedArt = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/')).sort();

async function mapAsset(assets: AssetService, id: string): Promise<MapAsset | null> {
  const asset = await assets.getAssetById(id);
  return asset?.type === 'map' ? asset : null;
}

async function sceneAsset(assets: AssetService, id: string): Promise<SceneAsset | null> {
  const asset = await assets.getAssetById(id);
  return asset?.type === 'scene' ? asset : null;
}

describe('libraryMaps.create', () => {
  it('optimises and stores a map with a thumbnail, prebuilds its mosaic, and refreshes assets', async () => {
    const { api, assets, files, collection, app } = await setup();
    vi.mocked(app.workspace.trigger).mockClear();

    const made = await api.libraryMaps.create({ collectionId: collection, name: 'Cragmaw Cave', image: png() });

    expect(optimize).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/png' }), 'map', { thumbnail: true });
    expect(made.mapFilePath).toMatch(/^atlas-vtt\/assets\/Cragmaw_Cave_.*\.webp$/);
    expect(files.get(made.mapFilePath)).toBe('map:image/png');
    expect(made.sceneId).toBeUndefined();
    expect(made.scenePath).toBeUndefined();
    expect(Object.isFrozen(made)).toBe(true);

    const record = await mapAsset(assets, made.id);
    expect(record).toMatchObject({ name: 'Cragmaw Cave', collection, mapFilePath: made.mapFilePath, tags: [] });
    expect(record?.thumbnailPath && files.get(record.thumbnailPath)).toBe('thumb');
    expect(prebuildMosaic).toHaveBeenCalledWith(app, made.mapFilePath);
    expect(app.workspace.trigger).toHaveBeenCalledWith('atlas-vtt:refresh-assets');
  });

  it('registers tags in the maps tag group, trimmed and deduplicated in collection spelling', async () => {
    const { api, assets, collection } = await setup();
    await assets.createTag(collection, 'maps', 'Cave');

    const made = await api.libraryMaps.create({
      collectionId: collection,
      name: 'Hidden Grotto',
      image: png(),
      tags: ['  cave  ', 'Underdark', '', 'UNDERDARK'],
    });

    const record = await mapAsset(assets, made.id);
    expect(record?.tags).toEqual(['Cave', 'Underdark']);
  });

  it('creates a scene on the map when createScene is true and avoids name collisions cleanly', async () => {
    const { api, assets, files, collection } = await setup();
    const first = await api.libraryMaps.create({ collectionId: collection, name: 'Keep', image: png(), tags: ['Castle'], createScene: true });
    const second = await api.libraryMaps.create({ collectionId: collection, name: 'Keep', image: png(), createScene: true });

    expect(first.sceneId).toBeTruthy();
    expect(first.scenePath).toBe(`atlas-vtt/collections/${collection}/scenes/Keep.atlasmap`);
    expect(files.has(first.scenePath!)).toBe(true);
    const firstScene = await sceneAsset(assets, first.sceneId!);
    expect(firstScene).toMatchObject({ name: 'Keep', collection, tags: ['Castle'], data: { mapPath: first.scenePath } });

    expect(second.sceneId).toBeTruthy();
    expect(second.scenePath).toBe(`atlas-vtt/collections/${collection}/scenes/Keep 2.atlasmap`);
    expect(files.has(second.scenePath!)).toBe(true);
    const secondScene = await sceneAsset(assets, second.sceneId!);
    expect(secondScene).toMatchObject({ name: 'Keep 2', collection, data: { mapPath: second.scenePath } });
  });

  it('rejects invalid input and unknown collections without converting or writing anything', async () => {
    const { api, files, collection } = await setup();
    const refused = [
      null,
      { collectionId: collection, name: '  ', image: png() },
      { collectionId: collection, name: 'Keep', image: 'not bytes' },
      { collectionId: collection, name: 'Keep', image: new ArrayBuffer(16) },
      { collectionId: collection, name: 'Keep', image: png(), tags: 'cave' },
      { collectionId: collection, name: 'Keep', image: png(), createScene: 'yes' },
      { collectionId: 'nowhere', name: 'Keep', image: png() },
    ];
    for (const input of refused) await expect(api.libraryMaps.create(input as never)).rejects.toThrow('libraryMaps.create');
    expect(optimize).not.toHaveBeenCalled();
    expect(storedArt(files)).toEqual([]);
  });

  it('writes nothing when the collection is deleted or Atlas unloads while converting', async () => {
    const { api, assets, files, collection } = await setup();
    optimize.mockImplementationOnce(async (file: File) => {
      await assets.deleteAssets([], { collections: [collection] });
      return { image: blob(`map:${file.type}`), thumbnail: blob('thumb'), preview: null };
    });
    await expect(api.libraryMaps.create({ collectionId: collection, name: 'Keep', image: png() })).rejects.toThrow('no collection');
    expect(storedArt(files)).toEqual([]);

    const second = await setup();
    optimize.mockImplementationOnce(async (file: File) => {
      second.unload();
      return { image: blob(`map:${file.type}`), thumbnail: blob('thumb'), preview: null };
    });
    await expect(second.api.libraryMaps.create({ collectionId: second.collection, name: 'Keep', image: png() })).rejects.toThrow('unloaded');
    expect(storedArt(second.files)).toEqual([]);
  });

  it('handles concurrent createScene calls without TOCTOU collisions', async () => {
    const { api, files, collection } = await setup();
    const [first, second] = await Promise.all([
      api.libraryMaps.create({ collectionId: collection, name: 'Keep', image: png(), createScene: true }),
      api.libraryMaps.create({ collectionId: collection, name: 'Keep', image: png(), createScene: true }),
    ]);

    const paths = [first.scenePath, second.scenePath].sort();
    expect(paths).toEqual([
      `atlas-vtt/collections/${collection}/scenes/Keep 2.atlasmap`,
      `atlas-vtt/collections/${collection}/scenes/Keep.atlasmap`,
    ]);
    expect(files.has(first.scenePath!)).toBe(true);
    expect(files.has(second.scenePath!)).toBe(true);
  });

  it('sanitizes scene filenames against path traversal and illegal characters and rolls back map on scene failure', async () => {
    const { api, assets, files, collection, app } = await setup();
    const scenesPrefix = `atlas-vtt/collections/${collection}/scenes/`;

    for (const tricky of ['../../outside', 'Level 1: Crypt', 'Floor 1/2', '...']) {
      const made = await api.libraryMaps.create({ collectionId: collection, name: tricky, image: png(), createScene: true });
      expect(made.scenePath?.startsWith(scenesPrefix)).toBe(true);
      expect(made.scenePath).not.toContain('..');
      const relative = made.scenePath!.slice(scenesPrefix.length);
      expect(relative).not.toMatch(/[\\/:*?"<>|]/);
      expect(files.has(made.scenePath!)).toBe(true);
    }

    const artBefore = storedArt(files);
    const originalCreate = vi.mocked(app.vault.create).getMockImplementation()!;
    vi.mocked(app.vault.create).mockImplementation(async (path, data) => {
      if (path.endsWith('.atlasmap')) throw new Error('disk full');
      return originalCreate(path, data);
    });
    try {
      await expect(api.libraryMaps.create({ collectionId: collection, name: 'Doomed', image: png(), createScene: true })).rejects.toThrow('disk full');
    } finally {
      vi.mocked(app.vault.create).mockImplementation(originalCreate);
    }
    expect((await assets.getAssets(collection, 'map')).map((m) => m.name)).not.toContain('Doomed');
    expect(storedArt(files)).toEqual(artBefore);
  });

  it('discards written map art and thumbnail if Atlas unloads during batch.write', async () => {
    const { api, assets, files, collection, app, unload } = await setup();
    const originalCreateBinary = vi.mocked(app.vault.createBinary).getMockImplementation()!;
    vi.mocked(app.vault.createBinary).mockImplementationOnce(async (path, data) => {
      const file = await originalCreateBinary(path, data);
      unload();
      return file;
    });

    await expect(api.libraryMaps.create({ collectionId: collection, name: 'Orphaned', image: png() })).rejects.toThrow('unloaded');
    expect(storedArt(files)).toEqual([]);
    expect(await assets.getAssets(collection, 'map')).toEqual([]);
  });
});
