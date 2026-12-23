// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi, LookSummary } from '../../../src/app/api/apiTypes';
import type { ViewAtlasStore } from '../../../src/app/storeFactory';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { openStore } from '../../helpers/historyScenes';

// Workers do not exist in jsdom: a token's art comes back converted as it was handed in, and each vellum is painted
// when the test lets it (at once unless it holds them).
const convert = vi.hoisted(() => vi.fn());
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertTokenArt: convert, optimizeUpload: convert }));
vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));
const viewed = vi.hoisted(() => ({ store: null as ViewAtlasStore | null }));
vi.mock('../../../src/app/soundRemote/remoteMapView', () => ({ remoteMapView: () => (viewed.store ? { getStore: () => viewed.store } : null) }));
const vellum = vi.hoisted(() => ({ render: vi.fn(), hold: false, paints: [] as Array<() => void> }));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  renderVellumImage: vellum.render,
}));

const { createAtlasApi } = await import('../../../src/app/api/atlasApi');
const { AssetService } = await import('../../../src/app/services/AssetService');
const { RingLibrary } = await import('../../../src/app/services/rings/RingLibrary');

function png(mark = 0): ArrayBuffer {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4]);
  bytes[33] = mark;
  return bytes.buffer;
}
/** A PNG that moves (APNG): its animation chunk comes before its image data. */
function apng(): ArrayBuffer {
  const bytes = new Uint8Array(new ArrayBuffer(53));
  bytes.set(new Uint8Array(png(), 0, 33));
  bytes.set([0, 0, 0, 8, 0x61, 0x63, 0x54, 0x4c, 0, 0, 0, 2, 0, 0, 0, 0], 33);
  return bytes.buffer;
}

const apps: App[] = [];
beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  convert.mockReset();
  convert.mockImplementation(async (file: File) => ({ image: new Blob([await file.arrayBuffer()]), thumbnail: new Blob(['thumbnail']), preview: null }));
  vellum.hold = false;
  vellum.paints.length = 0;
  vellum.render.mockReset();
  vellum.render.mockImplementation(() => new Promise((resolve) => {
    const paint = (): void => resolve({ image: new Blob([`vellum ${vellum.render.mock.calls.length}`]), thumbnail: null, preview: null, sourcePreview: null, clear: 0.3 });
    if (vellum.hold) vellum.paints.push(paint);
    else paint();
  }));
});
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

const vellumFiles = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.includes('vellum')).sort();
type Background = { picture: string; vellum: true | string; auto?: true };
const backgroundOf = (look: LookSummary | undefined): Background => look?.background as Background;
const shadowOf = (call: number): unknown => (vellum.render.mock.calls[call]![1] as { vellum: { shadow?: boolean } }).vellum.shadow;

describe('a vellum a plugin\'s call makes anew', () => {
  it('for a new picture alone, as Atlas Books updates its tokens: anew, still automatic, the old one trashed', async () => {
    const { api, files, collection } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1) });
    const [first] = await api.libraryTokens.list(collection);
    const old = backgroundOf(first!.look);
    expect(old).toMatchObject({ vellum: true, auto: true });

    const updated = await api.libraryTokens.update(made.id, { image: png(2) });
    expect(updated).toEqual({ id: made.id, imagePath: expect.any(String) });
    const [after] = await api.libraryTokens.list(collection);
    const remade = backgroundOf(after!.look);
    expect(remade).toMatchObject({ vellum: true, auto: true });
    expect(remade.picture).not.toBe(old.picture);
    expect(vellumFiles(files)).toEqual([remade.picture]);
  });

  it('for new whole art, in the colour chosen', async () => {
    const { api, collection } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1), look: { background: { vellum: '#9a7896' } } });
    const old = backgroundOf((await api.libraryTokens.list(collection))[0]!.look);
    await api.libraryTokens.update(made.id, { look: { art: { picture: png(3), scale: 1.2, x: 0, y: 0 } } });
    const remade = backgroundOf((await api.libraryTokens.list(collection))[0]!.look);
    expect(remade).toEqual({ picture: expect.any(String), vellum: '#9a7896' });
    expect(remade.picture).not.toBe(old.picture);
    expect(vellum.render).toHaveBeenCalledTimes(2);
  });

  it('never for a token whose background is None, nor for a change that keeps its art and opening', async () => {
    const { api, collection } = await atlas();
    const ghost = await api.libraryTokens.create({ collectionId: collection, name: 'Ghost', image: png(1), look: { background: null } });
    await api.libraryTokens.update(ghost.id, { image: png(2) });
    const imp = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1) });
    await api.libraryTokens.update(imp.id, { name: 'Imp lord', look: { colour: '#b00020', ring: 'atlas:wood' } });
    const listed = await api.libraryTokens.list(collection);
    expect(listed.find((token) => token.name === 'Ghost')!.look!.background).toBeNull();
    expect(listed.find((token) => token.name === 'Imp lord')!.look!.background).toMatchObject({ vellum: true, auto: true });
    expect(vellum.render).toHaveBeenCalledTimes(1);
  });

  it('casts no shadow behind art that moves', async () => {
    const { api, collection } = await atlas();
    await api.libraryTokens.create({ collectionId: collection, name: 'Wisp', image: png(1), look: { art: { picture: apng(), scale: 1, x: 0, y: 0 } } });
    await api.libraryTokens.create({ collectionId: collection, name: 'Flame', image: apng() });
    expect(shadowOf(0)).toBe(false);
    expect(shadowOf(1)).toBe(false);
  });

  it('leaves no file where Atlas unloads while it is made', async () => {
    const { api, files, collection, unload } = await atlas();
    vellum.hold = true;
    const call = api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1) });
    await vi.waitFor(() => expect(vellum.paints).toHaveLength(1));
    unload();
    vellum.paints[0]!();
    await expect(call).rejects.toThrow('unloaded');
    expect(vellumFiles(files)).toEqual([]);
    expect(await AssetService.getInstance(apps[0]!).getTokenAssets()).toEqual([]);
  });

  it('leaves no file where the call fails after it was made', async () => {
    const { api, app, files, collection } = await atlas();
    const assets = AssetService.getInstance(app);
    vellum.hold = true;
    const call = api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1) });
    await vi.waitFor(() => expect(vellum.paints).toHaveLength(1));
    await assets.deleteCollection(collection);
    vellum.paints[0]!();
    await expect(call).rejects.toThrow();
    expect(vellumFiles(files)).toEqual([]);
  });
});

describe('a vellum on a placed token through tokens.setLook', () => {
  async function placed(): Promise<{ api: AtlasApi; files: Map<string, string>; store: ViewAtlasStore; id: string }> {
    const { api, app, files } = await atlas();
    await app.vault.createBinary('art/a.png', png(1));
    const { store } = openStore();
    const [id] = store.getState().addTokens([{ x: 10, y: 20, imagePath: 'art/a.png' }]);
    viewed.store = store;
    await api.tokens.setLook(id!, { background: { vellum: true } });
    return { api, files, store, id: id! };
  }

  it('is made anew for new art, in one undo step', async () => {
    const { api, store, id } = await placed();
    const old = backgroundOf(api.tokens.list()[0]!.look);
    expect(old).toMatchObject({ vellum: true });
    await api.tokens.setLook(id, { art: { picture: png(4), scale: 1.1, x: 0, y: 0 } });
    const remade = backgroundOf(api.tokens.list()[0]!.look);
    expect(remade).toMatchObject({ vellum: true });
    expect(remade.picture).not.toBe(old.picture);
    store.temporal.getState().undo();
    expect(backgroundOf(api.tokens.list()[0]!.look).picture).toBe(old.picture);
  });

  it('leaves nothing where the token is deleted while it is made', async () => {
    const { api, files, store, id } = await placed();
    const before = vellumFiles(files);
    vellum.hold = true;
    const call = api.tokens.setLook(id, { art: { picture: png(4), scale: 1.1, x: 0, y: 0 } });
    await vi.waitFor(() => expect(vellum.paints).toHaveLength(1));
    store.getState().removeObjects([id]);
    vellum.paints[0]!();
    await call;
    expect(vellumFiles(files)).toEqual(before);
    expect([...files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/look-')).length).toBe(before.length);
  });
});
