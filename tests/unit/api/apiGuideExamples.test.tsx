// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import type { Measure } from '../../../src/app/ringPanel/import/importRings';
import type { ViewAtlasStore } from '../../../src/app/storeFactory';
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
const { releaseTokenEditor } = await import('../../../src/app/api/apiTokenEditor');
const { AssetService } = await import('../../../src/app/services/AssetService');
const { RingLibrary } = await import('../../../src/app/services/rings/RingLibrary');
const { useTokenPreviews } = await import('../../../src/app/packages/components/asset-manager/token-creator/useTokenPreviews');
const { useCreatorPlugins } = await import('../../../src/app/packages/components/asset-manager/token-creator/useCreatorPlugins');
const { discardCreatorDrafts } = await import('../../../src/app/packages/components/asset-manager/token-creator/creatorDraft');

// --- The guide's examples -------------------------------------------------------------------------------------

async function addGildedRing(api: AtlasApi, picture: ArrayBuffer): Promise<string> {
  // No opening given: Atlas finds it from the picture's transparency.
  // The same source again changes this ring instead of adding a second one.
  const ring = await api.rings.add({ name: 'Gilded frame', picture, source: 'my-plugin:gilded', licence: 'CC BY 4.0' });
  return ring.id;
}

async function setOnFire(api: AtlasApi, tokenId: string, ringId: string, flames: ArrayBuffer, flamesMoving: ArrayBuffer): Promise<void> {
  await api.libraryTokens.update(tokenId, {
    look: {
      ring: ringId,
      colour: '#c0392b',
      effects: [{ picture: flames, animation: flamesMoving, span: 1.8, at: 'behind' }],
    },
  });
}

function addPopOutEntry(api: AtlasApi, paintMask: (art: ArrayBuffer) => Promise<ArrayBuffer>, keepRecipe: (tokenId: string) => void): () => void {
  return api.tokenEditor.addEntry({
    title: 'Pop out',
    icon: 'sparkles',
    open: (edits) => {
      for (const edit of edits) {
        void (async () => {
          const art = await edit.art();
          if (!art) return;
          const mask = await paintMask(art.data);
          // Shows on the card at once; written into the vault only when the GM saves.
          await edit.set({ look: { over: { mask } } });
          const tokenId = await edit.saved;
          if (tokenId) keepRecipe(tokenId);
        })();
      }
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
const webm = (): ArrayBuffer => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x42, 0x86]).buffer;
const measure: Measure = async () => ({ found: { opening: { x: 0, y: 0, radius: 0.7 }, span: 1.2 } });

const apps: App[] = [];
beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  URL.createObjectURL = vi.fn(() => 'blob:card');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  viewed.store = null;
  discardCreatorDrafts();
  releaseTokenEditor();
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

it('sets a token on fire', async () => {
  const { api, collection } = await atlas();
  const ringId = await addGildedRing(api, png(1));
  const token = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png() });
  await setOnFire(api, token.id, ringId, png(3), webm());
  expect((await api.libraryTokens.list(collection))[0]!.look).toMatchObject({ ring: ringId, colour: '#c0392b', effects: [{ span: 1.8, at: 'behind' }] });
});

it('pops the art out on the card the GM edits, and keeps the recipe under the saved token\'s id', async () => {
  const { api, app, assets, collection } = await atlas();
  const view = renderHook(() => {
    const previews = useTokenPreviews('token', true);
    return { previews, host: useCreatorPlugins({ app, mode: 'token', previews, editToken: null, createTag: async (name) => name, takesCards: true, onCollection: () => undefined }) };
  });
  await act(() => api.tokenEditor.create([{ art: png(), name: 'Wyvern' }], collection));
  const recipes: string[] = [];
  addPopOutEntry(api, async () => png(8), (tokenId) => recipes.push(tokenId));
  act(() => view.result.current.host.entriesFor!(view.result.current.previews.previews)[0]!.open());
  await vi.waitFor(() => expect(view.result.current.previews.previews[0]!.look?.over).toBeDefined());

  const { saveTokenPreviews } = await import('../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews');
  await saveTokenPreviews({ app, assetService: assets, mode: 'token', previews: view.result.current.previews.previews, collection, tags: [], waitForOptimized: async () => undefined });
  const [token] = await api.libraryTokens.list(collection);
  await vi.waitFor(() => expect(recipes).toEqual([token!.id]));
  expect(token!.look!.over).toEqual({ mask: expect.stringMatching(/^atlas-vtt\/assets\//) });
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
