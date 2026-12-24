// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import type { ViewAtlasStore } from '../../../src/app/storeFactory';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { openStore } from '../../helpers/historyScenes';

/**
 * What a plugin that makes rings needs, each done through the API and drawn from what Atlas stores: the looks every
 * drawer reads, the players' page included, with no plugin running.
 */
const converted = vi.hoisted(() => async (file: Blob) => ({ image: new Blob([`converted ${file.size}`]), thumbnail: null, preview: null, sourcePreview: new Blob(['card']) }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertForPreview: converted, cropTokenImage: converted, optimizeUpload: converted, convertTokenArt: converted }));
vi.mock('../../../src/app/ringPanel/wholeArt', () => ({ convertWholeArt: () => Promise.reject(new Error('no workers')) }));
vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));
const viewed = vi.hoisted(() => ({ store: null as ViewAtlasStore | null }));
vi.mock('../../../src/app/soundRemote/remoteMapView', () => ({ remoteMapView: () => (viewed.store ? { getStore: () => viewed.store } : null) }));

const { createAtlasApi } = await import('../../../src/app/api/atlasApi');
const { AssetService } = await import('../../../src/app/services/AssetService');
const { RingLibrary } = await import('../../../src/app/services/rings/RingLibrary');
const { TokenLookResolver } = await import('../../../src/app/services/tokenLooks/TokenLookResolver');

function png(mark = 0): ArrayBuffer {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4]);
  bytes[33] = mark;
  return bytes.buffer;
}

const apps: App[] = [];
beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
});
afterEach(() => {
  viewed.store = null;
  for (const app of apps.splice(0)) RingLibrary.forApp(app).destroy();
});

interface Atlas {
  api: AtlasApi;
  app: App;
  assets: InstanceType<typeof AssetService>;
  collection: string;
  /** What a drawer shows of a token placed from `assetId` with `own` changes of its own, from what is stored alone. */
  shown: (placed: { assetId: string; imagePath: string; ringColor?: string; look?: never }) => ReturnType<InstanceType<typeof TokenLookResolver>['shownLook']>;
}

async function atlas(): Promise<Atlas> {
  const { app } = createInMemoryApp();
  apps.push(app);
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  await RingLibrary.forApp(app).load();
  const collection = (await assets.createCollection('Bestiary')).id;
  const api = createAtlasApi(app, () => app, '1.0.0', { openAssetManager: () => undefined, openStartPage: async () => null });
  const shown: Atlas['shown'] = (placed) => {
    const rings = RingLibrary.forApp(app);
    const resolver = new TokenLookResolver({
      libraryTokens: () => assets.loadedTokenAssets(), onLibraryChange: () => () => undefined,
      ring: (id) => rings.get(id)?.shown ?? null, onRingsChange: () => () => undefined,
      defaultRing: () => 'atlas:iron', onDefaultRingChange: () => () => undefined, vaultUrl: () => null,
    });
    return resolver.shownLook({ id: 'placed', ...placed });
  };
  return { api, app, assets, collection, shown };
}

it('adds a ring of its own with a Foundry sheet\'s frame and background, which stays when the plugin goes', async () => {
  const { api, app, collection, shown } = await atlas();
  const ring = await api.rings.add({ name: 'Gilded frame', picture: png(1), background: png(2), opening: { x: 0, y: 0, radius: 0.72 }, span: 1.3, source: 'ring-studio:foundry/gilded', author: 'A. Maker', licence: 'CC BY 4.0' });
  const made = await api.libraryTokens.create({ collectionId: collection, name: 'Knight', image: png(), look: { ring: ring.id } });

  // Read again from the vault, as a device without the plugin, or the players' page through the GM, would.
  RingLibrary.forApp(app).destroy();
  await RingLibrary.forApp(app).load();
  const look = shown({ assetId: made.id, imagePath: made.imagePath });
  expect(look.ring).toMatchObject({ id: ring.id, span: 1.3, background: { kind: 'vault' } });
  expect(api.rings.list().find((each) => each.id === ring.id)).toMatchObject({ source: 'ring-studio:foundry/gilded', author: 'A. Maker' });
});

it('takes the live colour another plugin sets, over the look\'s own', async () => {
  const { api, collection, shown } = await atlas();
  const made = await api.libraryTokens.create({ collectionId: collection, name: 'Ogre', image: png(), look: { colour: '#00ff00' } });
  const { store } = openStore();
  const [id] = store.getState().addTokens([{ x: 0, y: 0, imagePath: made.imagePath, assetId: made.id }]);
  viewed.store = store;
  api.tokens.setColour([id!], '#aa0000');
  const placed = store.getState().objects.tokens[id!]!;
  expect(api.tokens.list()[0]).toMatchObject({ assetId: made.id, ringColour: '#aa0000' });
  expect(shown({ assetId: made.id, imagePath: made.imagePath, ...(placed.ringColor && { ringColor: placed.ringColor }) }).colour).toBe('#aa0000');
});

it('turns a baked token back into its art and a ring', async () => {
  const { api, assets, collection, shown } = await atlas();
  const ring = await api.rings.add({ name: 'Studio ring', picture: png(1), opening: { x: 0, y: 0, radius: 0.7 } });
  const baked = await api.libraryTokens.create({ collectionId: collection, name: 'Baked', image: png(9), look: { ring: null } });
  expect((await assets.getAssetById(baked.id))).toMatchObject({ showRing: false });

  await api.libraryTokens.update(baked.id, { image: png(), look: { ring: ring.id } });
  expect(await assets.getAssetById(baked.id)).toMatchObject({ showRing: true, look: { ring: ring.id } });
  expect(shown({ assetId: baked.id, imagePath: baked.imagePath }).ring?.id).toBe(ring.id);
});
