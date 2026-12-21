// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// Workers and canvases do not exist in jsdom; the conversion itself is covered by the image pipeline's tests.
const convert = vi.hoisted(() => vi.fn());
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertTokenArt: convert, optimizeUpload: convert }));

/** The first bytes of a 2×3 PNG: enough for Atlas to read its header. */
function png(): ArrayBuffer {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 3]);
  return bytes.buffer;
}

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  convert.mockReset();
  convert.mockImplementation(async () => ({ image: new Blob(['art']), thumbnail: new Blob(['thumbnail']), preview: null }));
});

async function setup(): Promise<{ api: AtlasApi; assets: AssetService; collection: string }> {
  const { app } = createInMemoryApp();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = (await assets.createCollection('Bestiary')).id;
  return { api: createAtlasApi(app, () => app, '1.0.0'), assets, collection };
}

async function tagsOf(assets: AssetService, id: string): Promise<string[] | undefined> {
  const asset = await assets.getAssetById(id);
  return asset?.type === 'token' ? (asset as TokenAsset).tags : undefined;
}

const registered = async (assets: AssetService, collection: string): Promise<string[]> =>
  (await assets.getCollectionTags(collection, 'tokens')).map((tag) => tag.name).sort();

describe('the tags of library tokens a plugin makes', () => {
  it('are given on create as the token creator gives them: trimmed, none empty, once each, in the collection\'s spelling, and registered', async () => {
    const { api, assets, collection } = await setup();
    await assets.createTag(collection, 'tokens', 'Swamp');

    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Marsh Warden', image: png(), tags: ['  Wardens Guide ', '', 'Wardens Guide', 'swamp', '   '] });

    expect(await tagsOf(assets, made.id)).toEqual(['Wardens Guide', 'Swamp']);
    expect(await registered(assets, collection)).toEqual(['Swamp', 'Wardens Guide']);
    const [listed] = await api.libraryTokens.list(collection);
    expect(listed?.tags).toEqual(['Wardens Guide', 'Swamp']);
  });

  it('are none when create is given none', async () => {
    const { api, assets, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    expect(await tagsOf(assets, made.id)).toEqual([]);
    expect((await api.libraryTokens.list(collection))[0]?.tags).toEqual([]);
  });

  it('are replaced by update when it is given tags, and stay when it is not', async () => {
    const { api, assets, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), tags: ['Swamp'] });

    await api.libraryTokens.update(made.id, { name: 'Green Hag' });
    expect(await tagsOf(assets, made.id)).toEqual(['Swamp']);

    await api.libraryTokens.update(made.id, { tags: [' Fey ', 'Wardens Guide'] });
    expect(await tagsOf(assets, made.id)).toEqual(['Fey', 'Wardens Guide']);
    expect(await registered(assets, collection)).toEqual(['Fey', 'Swamp', 'Wardens Guide']);

    await api.libraryTokens.update(made.id, { tags: [] });
    expect(await tagsOf(assets, made.id)).toEqual([]);
  });

  it('list a tag the asset manager gave by its id under the tag\'s name', async () => {
    const { api, assets, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    const tag = await assets.createTag(collection, 'tokens', 'Night Hags');
    await assets.updateAsset(made.id, { tags: [tag.id] });
    expect((await api.libraryTokens.list(collection))[0]?.tags).toEqual(['Night Hags']);
  });

  it('refuse what is no list of texts, writing nothing', async () => {
    const { api, assets, collection } = await setup();
    await expect(api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), tags: 'Swamp' as never })).rejects.toThrow('tags is no list of texts');
    await expect(api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), tags: [3] as never })).rejects.toThrow('tags is no list of texts');
    expect(await assets.getTokenAssets()).toEqual([]);
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), tags: ['Swamp'] });
    await expect(api.libraryTokens.update(made.id, { tags: null as never })).rejects.toThrow('tags is no list of texts');
    expect(await tagsOf(assets, made.id)).toEqual(['Swamp']);
  });
});
