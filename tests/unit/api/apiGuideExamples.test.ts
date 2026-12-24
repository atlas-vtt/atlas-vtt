// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import type { Measure } from '../../../src/app/ringPanel/import/importRings';
import type { ViewAtlasStore } from '../../../src/app/storeFactory';
import type { TokenEntity } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { openStore } from '../../helpers/historyScenes';

/** The four examples of the guide for plugin authors, as it prints them, each run against the real API. */
const converted = vi.hoisted(() => async () => ({ image: new Blob(['art']), thumbnail: null, preview: null, sourcePreview: new Blob(['card']) }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertForPreview: converted, cropTokenImage: converted, optimizeUpload: converted, convertTokenArt: converted }));
vi.mock('../../../src/app/ringPanel/wholeArt', () => ({ convertWholeArt: () => Promise.reject(new Error('no workers')) }));
vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));
const viewed = vi.hoisted(() => ({ store: null as ViewAtlasStore | null }));
vi.mock('../../../src/app/soundRemote/remoteMapView', () => ({ remoteMapView: () => (viewed.store ? { getStore: () => viewed.store } : null) }));

const { createAtlasApi } = await import('../../../src/app/api/atlasApi');
const { AssetService } = await import('../../../src/app/services/AssetService');
const { RingLibrary } = await import('../../../src/app/services/rings/RingLibrary');
const { companionMenuRows } = await import('../../../src/app/api/tokenAccess');

// --- The guide's examples -------------------------------------------------------------------------------------

async function addGildedRing(api: AtlasApi, picture: ArrayBuffer): Promise<string> {
  // No opening given: Atlas finds it from the picture's transparency.
  // The same source again changes this ring instead of adding a second one.
  const ring = await api.rings.add({ name: 'Gilded frame', picture, source: 'my-plugin:gilded', licence: 'CC BY 4.0' });
  return ring.id;
}

async function addUndead(api: AtlasApi, collectionId: string, name: string, image: ArrayBuffer, boneRing: string): Promise<string> {
  const token = await api.libraryTokens.create({ collectionId, name, image, look: { ring: boneRing, colour: '#d8d2b8' } });
  return token.id;
}

function addFrameRow(api: AtlasApi, ringId: string): () => void {
  return api.tokens.addMenuItem({
    title: 'Gilded frame',
    icon: 'frame',
    onClick: (_token, tokens) => {
      // Every copy of these library tokens wears it from now on.
      for (const id of new Set(tokens.flatMap((each) => each.assetId ?? []))) void api.libraryTokens.update(id, { look: { ring: ringId } });
    },
  });
}

function markBloodied(api: AtlasApi, name: string): void {
  const ids = api.tokens.list().filter((token) => token.name === name).map((token) => token.id);
  api.tokens.setColour(ids, '#b00020');
}

// --- Running them ---------------------------------------------------------------------------------------------

function png(mark = 0): ArrayBuffer {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4]);
  bytes[33] = mark;
  return bytes.buffer;
}
const measure: Measure = async () => ({ found: { opening: { x: 0, y: 0, radius: 0.7 }, span: 1.2 } });

const apps: App[] = [];
beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
});
afterEach(() => {
  viewed.store = null;
  for (const app of apps.splice(0)) RingLibrary.forApp(app).destroy();
});

async function atlas(): Promise<{ api: AtlasApi; app: App; assets: InstanceType<typeof AssetService>; collection: string }> {
  const { app } = createInMemoryApp();
  apps.push(app);
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  await RingLibrary.forApp(app).load();
  const collection = (await assets.createCollection('Bestiary')).id;
  return { api: createAtlasApi(app, () => app, '1.0.0', { openAssetManager: () => undefined, openStartPage: async () => null, measureRing: measure }), app, assets, collection };
}

it('adds a ring, once however often it runs', async () => {
  const { api } = await atlas();
  const id = await addGildedRing(api, png(1));
  expect(await addGildedRing(api, png(2))).toBe(id);
  expect(api.rings.list().filter((ring) => !ring.builtIn)).toEqual([expect.objectContaining({ id, name: 'Gilded frame', opening: { x: 0, y: 0, radius: 0.7 } })]);
});

it('makes a token in a ring of its own', async () => {
  const { api, collection } = await atlas();
  const ringId = await addGildedRing(api, png(1));
  const id = await addUndead(api, collection, 'Skeleton', png(), ringId);
  expect(await api.libraryTokens.list(collection)).toEqual([expect.objectContaining({ id, name: 'Skeleton', look: { ring: ringId, colour: '#d8d2b8' } })]);
});

it('frames the tokens a row of the map\'s token menu is chosen for', async () => {
  const { api, collection } = await atlas();
  const ringId = await addGildedRing(api, png(1));
  const made = await api.libraryTokens.create({ collectionId: collection, name: 'Knight', image: png() });
  const { store } = openStore();
  const [id] = store.getState().addTokens([{ x: 0, y: 0, imagePath: made.imagePath, assetId: made.id }]);
  const remove = addFrameRow(api, ringId);
  const tokens = (): Record<string, TokenEntity> => store.getState().objects.tokens;
  companionMenuRows(tokens, tokens()[id!]!, [id!])[0]!.run();
  remove();
  await vi.waitFor(async () => expect((await api.libraryTokens.list(collection))[0]!.look).toEqual({ ring: ringId }));
  expect(companionMenuRows(tokens, tokens()[id!]!, [id!])).toEqual([]);
});

it('marks the ogres bloodied for everyone at the table', async () => {
  const { api } = await atlas();
  const { store } = openStore();
  const [, imp] = store.getState().addTokens([{ x: 0, y: 0, imagePath: 'art/ogre.png', kind: 'character', name: 'Ogre' }, { x: 70, y: 0, imagePath: 'art/imp.png', kind: 'character', name: 'Imp' }]);
  viewed.store = store;
  markBloodied(api, 'Ogre');
  expect(api.tokens.list().map((token) => [token.name, token.ringColour])).toEqual(expect.arrayContaining([['Ogre', '#b00020'], ['Imp', null]]));
  expect(store.getState().objects.tokens[imp!]!.ringColor).toBeUndefined();
});
