// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// Workers do not exist in jsdom: a token's art comes back converted, a vellum as a picture leaving `vellum.clear` of its opening clear.
const convert = vi.hoisted(() => vi.fn());
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertTokenArt: convert, optimizeUpload: convert }));
vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));
const vellum = vi.hoisted(() => ({ clear: 0.3, render: vi.fn() }));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  renderVellumImage: vellum.render,
}));

const { createAtlasApi } = await import('../../../src/app/api/atlasApi');
const { AssetService } = await import('../../../src/app/services/AssetService');

const png = (): ArrayBuffer => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4]).buffer;

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  convert.mockReset();
  convert.mockImplementation(async () => ({ image: new Blob(['converted']), thumbnail: new Blob(['thumbnail']), preview: null }));
  vellum.clear = 0.3;
  vellum.render.mockReset();
  vellum.render.mockImplementation(async () => ({ image: new Blob(['vellum']), thumbnail: null, preview: null, sourcePreview: null, clear: vellum.clear }));
});

async function atlas(): Promise<{ api: AtlasApi; app: App; files: Map<string, string>; collection: string }> {
  const { app, files } = createInMemoryApp();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = (await assets.createCollection('Bestiary')).id;
  return { api: createAtlasApi(app, () => app, '1.0.0'), app, files, collection };
}

describe('vellum through the API', () => {
  it('comes by itself to a new token with a ring, as in Create tokens, and to none without one', async () => {
    const { api, app, files, collection } = await atlas();
    await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png() });
    await api.libraryTokens.create({ collectionId: collection, name: 'Bare', image: png(), look: { ring: null } });
    const backgrounds = Object.fromEntries((await AssetService.getInstance(app).getTokenAssets()).map((token) => [token.name, token.look?.background]));
    const { picture } = backgrounds.Imp as { picture: string };
    expect(backgrounds).toEqual({ Imp: { picture, vellum: true, auto: true }, Bare: undefined });
    expect(files.get(picture)).toBe('vellum');
    expect(vellum.render).toHaveBeenCalledTimes(1);
  });
});
