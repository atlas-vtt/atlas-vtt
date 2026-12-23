// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi, TokenEdit } from '../../../src/app/api/apiTypes';
import type { ViewAtlasStore } from '../../../src/app/storeFactory';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { openStore } from '../../helpers/historyScenes';

/**
 * What Ring Studio does today by reaching into Atlas (`src/atlas/internals.ts`: reading React, simulating drops,
 * rewriting map files), each done through the API, and drawn from what Atlas stores: the looks every drawer reads,
 * the players' page included, with no plugin running.
 */
const converted = vi.hoisted(() => async (file: Blob) => ({ image: new Blob([`converted ${file.size}`]), thumbnail: null, preview: null, sourcePreview: new Blob(['card']) }));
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
const { TokenLookResolver } = await import('../../../src/app/services/tokenLooks/TokenLookResolver');
const { discardCreatorDrafts } = await import('../../../src/app/packages/components/asset-manager/token-creator/creatorDraft');
const { saveTokenPreviews } = await import('../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews');
const { useTokenPreviews } = await import('../../../src/app/packages/components/asset-manager/token-creator/useTokenPreviews');
const { useCreatorPlugins } = await import('../../../src/app/packages/components/asset-manager/token-creator/useCreatorPlugins');

function png(mark = 0): ArrayBuffer {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4]);
  bytes[33] = mark;
  return bytes.buffer;
}
const webm = (): ArrayBuffer => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x42, 0x86]).buffer;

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

interface Atlas {
  api: AtlasApi;
  app: App;
  files: Map<string, string>;
  assets: InstanceType<typeof AssetService>;
  collection: string;
  /** What a drawer shows of a token placed from `assetId` with `own` changes of its own, from what is stored alone. */
  shown: (placed: { assetId: string; imagePath: string; ringColor?: string; look?: never }) => ReturnType<InstanceType<typeof TokenLookResolver>['shownLook']>;
}

async function atlas(): Promise<Atlas> {
  const { app, files } = createInMemoryApp();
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
  return { api, app, files, assets, collection, shown };
}

/** Create tokens or Edit token, with an entry of Ring Studio's in its ring panel; `edit` hands it the first card. */
function creator(app: App, editToken: { id: string; name: string; imageUrl: string; imagePath: string; tags: string[] } | null = null) {
  const view = renderHook(() => {
    const previews = useTokenPreviews('token', !editToken);
    const host = useCreatorPlugins({ app, mode: 'token', previews, editToken, createTag: async (name) => name, takesCards: !editToken, onCollection: () => undefined });
    return { previews, host };
  });
  const edit = (api: AtlasApi): TokenEdit => {
    let handed: readonly TokenEdit[] = [];
    const remove = api.tokenEditor.addEntry({ title: 'Ring Studio', open: (edits) => { handed = edits; } });
    act(() => view.result.current.host.entriesFor!(view.result.current.previews.previews)[0]!.open());
    remove();
    return handed[0]!;
  };
  return { view, edit };
}

const settle = (): Promise<void> => act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); });

it('adds a ring of its own with a Foundry sheet\'s frame and background, which stays when the plugin goes', async () => {
  const { api, app, collection, shown } = await atlas();
  const ring = await api.rings.add({ name: 'Gilded frame', picture: png(1), background: png(2), opening: { x: 0, y: 0, radius: 0.72 }, span: 1.3, source: 'ring-studio:foundry/gilded', author: 'A. Maker', licence: 'CC BY 4.0' });
  const made = await api.libraryTokens.create({ collectionId: collection, name: 'Knight', image: png(), look: { ring: ring.id } });

  // Read again from the vault, as a device without Ring Studio, or the players' page through the GM, would.
  RingLibrary.forApp(app).destroy();
  await RingLibrary.forApp(app).load();
  const look = shown({ assetId: made.id, imagePath: made.imagePath });
  expect(look.ring).toMatchObject({ id: ring.id, span: 1.3, background: { kind: 'vault' } });
  expect(api.rings.list().find((each) => each.id === ring.id)).toMatchObject({ source: 'ring-studio:foundry/gilded', author: 'A. Maker' });
});

it('paints a pop-out onto the card being edited, and finds its recipe again by the token\'s id', async () => {
  const { api, app, files, assets, collection, shown } = await atlas();
  const made = await api.libraryTokens.create({ collectionId: collection, name: 'Wyvern', image: png() });
  const { view, edit } = creator(app, { id: made.id, name: 'Wyvern', imageUrl: 'app://wyvern', imagePath: made.imagePath, tags: [] });
  act(() => view.result.current.previews.reset({ id: made.id, name: 'Wyvern', imageUrl: 'app://wyvern', imagePath: made.imagePath, tags: [] }));
  const card = edit(api);
  expect(card.id).toBe(made.id);
  expect(new TextDecoder().decode((await card.art())!.data)).toBe(files.get(made.imagePath));

  await act(() => card.set({ look: { over: { mask: png(7) } } }));
  const saved = await saveTokenPreviews({
    app, assetService: assets, mode: 'token', previews: view.result.current.previews.previews, collection, tags: [], waitForOptimized: async () => undefined,
    editToken: { id: made.id, name: 'Wyvern', imageUrl: 'app://wyvern', imagePath: made.imagePath, tags: [] },
  });
  expect(saved).toBe(1);
  await expect(card.saved).resolves.toBe(made.id);
  const look = shown({ assetId: made.id, imagePath: made.imagePath });
  expect(look.over).toMatchObject({ kind: 'mask', mask: { kind: 'vault' } });
  expect(files.has((look.over as { mask: { path: string } }).mask.path)).toBe(true);
});

it('puts an animated effect on a token as a layer of its look', async () => {
  const { api, collection, shown } = await atlas();
  const made = await api.libraryTokens.create({ collectionId: collection, name: 'Fire elemental', image: png() });
  await api.libraryTokens.update(made.id, { look: { effects: [{ picture: png(3), animation: webm(), span: 2, at: 'front', tint: true }] } });
  const [effect] = shown({ assetId: made.id, imagePath: made.imagePath }).effects;
  expect(effect).toMatchObject({ span: 2, at: 'front', tinted: true, picture: { kind: 'vault' }, animation: { kind: 'vault', path: expect.stringMatching(/\.webm$/) } });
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

it('opens a folder of art at once as cards, each with its look, and learns each token\'s id as it is saved', async () => {
  const { api, app, assets, collection } = await atlas();
  const { view, edit } = creator(app);
  const folder = Array.from({ length: 12 }, (_, index) => ({ art: png(index), name: `Goblin ${index + 1}`, tags: ['Goblins'], look: { ring: 'atlas:wood' } }));
  await act(() => api.tokenEditor.create(folder, collection));
  await settle();
  expect(view.result.current.previews.previews).toHaveLength(12);
  const card = edit(api);
  await saveTokenPreviews({ app, assetService: assets, mode: 'token', previews: view.result.current.previews.previews, collection, tags: [], waitForOptimized: async () => undefined });
  const tokens = await api.libraryTokens.list(collection);
  expect(tokens).toHaveLength(12);
  expect(tokens.every((token) => token.look?.ring === 'atlas:wood' && token.tags.includes('Goblins'))).toBe(true);
  await expect(card.saved).resolves.toBe(tokens.find((token) => token.name === 'Goblin 1')!.id);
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
