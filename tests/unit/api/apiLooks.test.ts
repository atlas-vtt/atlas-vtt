// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import type { ViewAtlasStore } from '../../../src/app/storeFactory';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { openStore } from '../../helpers/historyScenes';

// Workers and canvases do not exist in jsdom; the conversion itself is covered by the image pipeline's tests.
const convert = vi.hoisted(() => vi.fn());
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertTokenArt: convert, optimizeUpload: convert }));
vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));
const viewed = vi.hoisted(() => ({ store: null as ViewAtlasStore | null }));
vi.mock('../../../src/app/soundRemote/remoteMapView', () => ({ remoteMapView: () => (viewed.store ? { getStore: () => viewed.store } : null) }));

const { createAtlasApi } = await import('../../../src/app/api/atlasApi');
const { AssetService } = await import('../../../src/app/services/AssetService');
const { RingLibrary } = await import('../../../src/app/services/rings/RingLibrary');

function png(mark = 0): ArrayBuffer {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4]);
  bytes[33] = mark;
  return bytes.buffer;
}

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  convert.mockReset();
  convert.mockImplementation(async (file: File) => ({ image: new Blob([`converted:${file.type}`]), thumbnail: new Blob(['thumbnail']), preview: null }));
});
const apps: App[] = [];
afterEach(() => {
  viewed.store = null;
  for (const app of apps.splice(0)) RingLibrary.forApp(app).destroy();
});

async function atlas(): Promise<{ api: AtlasApi; app: App; files: Map<string, string>; collection: string; unload: () => void }> {
  const { app, files } = createInMemoryApp();
  apps.push(app);
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = (await assets.createCollection('Bestiary')).id;
  let running: App | null = app;
  return { api: createAtlasApi(app, () => running, '1.0.0'), app, files, collection, unload: () => { running = null; } };
}

describe('the ring and colour of a library token', () => {
  it('are stored, listed and replaced one by one; null gives both back to Atlas\'s default', async () => {
    const { api, app, collection } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Wyvern', image: png(), look: { ring: 'atlas:oak', colour: '#AA2200' } });
    const look = async (): Promise<unknown> => (await api.libraryTokens.list(collection))[0]!.look;
    expect(await look()).toEqual({ ring: 'atlas:oak', colour: '#aa2200' });
    expect(Object.isFrozen(await look())).toBe(true);
    // It is a new token like any other, and starts with depth.
    expect((await AssetService.getInstance(app).getAssetById(made.id) as { look?: unknown }).look).toEqual({ ring: 'atlas:oak', colour: '#aa2200', depth: true });

    await api.libraryTokens.update(made.id, { look: { colour: null } });
    expect(await look()).toEqual({ ring: 'atlas:oak' });
    await api.libraryTokens.update(made.id, { look: { ring: null, colour: '#00ff00' } });
    expect(await look()).toEqual({ ring: null, colour: '#00ff00' });
    expect(await AssetService.getInstance(app).getAssetById(made.id)).toMatchObject({ showRing: false });

    await api.libraryTokens.update(made.id, { look: null });
    expect(await look()).toBeUndefined();
    expect(await AssetService.getInstance(app).getAssetById(made.id)).toMatchObject({ showRing: true });
  });

  it('change alone: what the GM chose in the ring panel stays, its pictures too, and is not listed', async () => {
    const { api, app, files, collection } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), look: { ring: 'atlas:oak' } });
    const chosen = {
      background: { picture: 'atlas-vtt/assets/look-back.webp' }, over: 'top' as const,
      effects: [{ picture: 'atlas-vtt/assets/look-fire.webp', span: 1.5, at: 'behind' as const }],
    };
    for (const path of ['atlas-vtt/assets/look-back.webp', 'atlas-vtt/assets/look-fire.webp']) await app.vault.createBinary(path, png(7));
    await AssetService.getInstance(app).updateAsset(made.id, { look: { ring: 'atlas:oak', ...chosen } });
    const stored = async (): Promise<unknown> => (await AssetService.getInstance(app).getAssetById(made.id) as { look?: unknown }).look;

    await api.libraryTokens.update(made.id, { look: { ring: 'atlas:wood', colour: '#102030' } });
    expect(await stored()).toEqual({ ring: 'atlas:wood', colour: '#102030', ...chosen });
    expect((await api.libraryTokens.list(collection))[0]!.look).toEqual({ ring: 'atlas:wood', colour: '#102030' });
    await api.libraryTokens.update(made.id, { look: null });
    expect(await stored()).toEqual(chosen);
    expect(files.has('atlas-vtt/assets/look-back.webp') && files.has('atlas-vtt/assets/look-fire.webp')).toBe(true);
  });

  it('are listed as no ring for a token turned off before looks, also once it has a colour', async () => {
    const { api, app, collection } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Old', image: png(), look: { ring: null } });
    await AssetService.getInstance(app).updateAsset(made.id, { look: undefined, showRing: false });
    expect((await api.libraryTokens.list(collection))[0]!.look).toEqual({ ring: null });
    await api.libraryTokens.update(made.id, { look: { colour: '#102030' } });
    expect((await api.libraryTokens.list(collection))[0]!.look).toEqual({ ring: null, colour: '#102030' });
  });

  it('reach the copies on a map of a token turned off before looks, once it goes back to the default ring', async () => {
    const { api, app, collection } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Old', image: png(), look: { ring: null } });
    await AssetService.getInstance(app).updateAsset(made.id, { look: undefined, showRing: false });
    const map = 'Maps/old.atlasmap';
    const stored = { state: { objects: { tokens: { t: { id: 't', kind: 'token', imagePath: made.imagePath, assetId: made.id, showRing: false, x: 0, y: 0 } } } }, version: 0 };
    await app.vault.create(map, JSON.stringify(stored));
    await api.libraryTokens.update(made.id, { look: null });
    const after = JSON.parse(await app.vault.read(app.vault.getFileByPath(map)!)) as typeof stored;
    expect(after.state.objects.tokens.t.showRing ?? true).toBe(true);
  });

  it('refuse a look that is none and every field but the two, writing no token', async () => {
    const { api, collection } = await atlas();
    const refused = [{ ring: 'ring_nowhere' }, { ring: 7 }, { colour: 'red' }, { background: { vellum: true } }, { effects: [] }, { over: 'top' }, 'atlas:oak', null];
    for (const look of refused) await expect(api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), look: look as never })).rejects.toThrow('libraryTokens.create: look');
    expect(await api.libraryTokens.list(collection)).toEqual([]);
  });

  it('take a field handed in as undefined as left out, as every other call of the API does', async () => {
    const { api, collection } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Orc', image: png(), look: { ring: 'atlas:oak', colour: undefined } as never });
    await api.libraryTokens.update(made.id, { look: { ring: undefined, colour: '#ff0000' } as never });
    expect((await api.libraryTokens.list(collection))[0]!.look).toEqual({ ring: 'atlas:oak', colour: '#ff0000' });
  });
});

it('sets the live colour of several tokens on the map in one undo step', async () => {
  const { api } = await atlas();
  const { store, history } = openStore();
  const ids = store.getState().addTokens([{ x: 10, y: 20, imagePath: 'art/a.png' }, { x: 30, y: 40, imagePath: 'art/b.png' }]);
  viewed.store = store;
  const steps = history().pastStates.length;
  api.tokens.setColour([...ids, 'gone'], '#FF0000');
  expect(history().pastStates.length).toBe(steps + 1);
  expect(api.tokens.list().map((token) => token.ringColour)).toEqual(['#ff0000', '#ff0000']);
  expect(api.tokens.list()[0]).toMatchObject({ imagePath: 'art/a.png' });
  api.tokens.setColour([ids[0]!], null);
  expect(store.getState().objects.tokens[ids[0]!]!.ringColor).toBeUndefined();
  expect(() => api.tokens.setColour(ids, 'blue')).toThrow('tokens.setColour');
});
