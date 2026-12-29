// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import type { TokenAsset } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// Workers do not exist in jsdom: a token's art comes back converted as it was handed in, and each vellum is painted
// when the test lets it (at once unless it holds them).
const convert = vi.hoisted(() => vi.fn());
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertTokenArt: convert, optimizeUpload: convert }));
vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));
const vellum = vi.hoisted(() => ({ render: vi.fn(), hold: false, paints: [] as Array<() => void> }));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  renderVellumImage: vellum.render,
}));

const { createAtlasApi } = await import('../../../src/app/api/atlasApi');
const { AssetService } = await import('../../../src/app/services/AssetService');
const { RingLibrary } = await import('../../../src/app/services/rings/RingLibrary');
const { changeLibraryLook } = await import('../../../src/app/ringPanel/vellum/libraryVellum');
const { setLibraryTokenLook } = await import('../../../src/app/services/tokenRingSync');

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
/** What stands behind the library token `name`, as stored: the API lists only its ring and colour. */
const backgroundOf = async (app: App, name: string): Promise<Background> =>
  (await AssetService.getInstance(app).getTokenAssets()).find((token) => token.name === name)?.look?.background as Background;
const shadowOf = (call: number): unknown => (vellum.render.mock.calls[call]![1] as { vellum: { shadow?: boolean } }).vellum.shadow;

describe('a vellum a plugin\'s call makes anew', () => {
  it('for a new picture alone, as Atlas Books updates its tokens: anew, still automatic, the old one trashed', async () => {
    const { api, app, files, collection } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1) });
    const old = await backgroundOf(app, 'Imp');
    expect(old).toMatchObject({ vellum: true, auto: true });

    const updated = await api.libraryTokens.update(made.id, { image: png(2) });
    expect(updated).toEqual({ id: made.id, imagePath: expect.any(String) });
    const remade = await backgroundOf(app, 'Imp');
    expect(remade).toMatchObject({ vellum: true, auto: true });
    expect(remade.picture).not.toBe(old.picture);
    expect(vellumFiles(files)).toEqual([remade.picture]);
  });

  it('for a new picture in the colour the GM chose, and for a ring of another opening', async () => {
    const { api, app, collection } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1) });
    const old = await backgroundOf(app, 'Imp');
    await AssetService.getInstance(app).updateAsset(made.id, { look: { background: { picture: old.picture, vellum: '#9a7896' } } });
    await api.libraryTokens.update(made.id, { image: png(3) });
    const remade = await backgroundOf(app, 'Imp');
    expect(remade).toEqual({ picture: expect.any(String), vellum: '#9a7896' });
    expect(remade.picture).not.toBe(old.picture);

    const wide = await api.rings.add({ name: 'Wide', picture: png(4), opening: { x: 0, y: 0, radius: 0.5 }, span: 1.4 });
    await api.libraryTokens.update(made.id, { look: { ring: wide.id } });
    expect((await backgroundOf(app, 'Imp')).picture).not.toBe(remade.picture);
    expect(vellum.render).toHaveBeenCalledTimes(3);
  });

  it('shows new art in place of the whole art a token of Create tokens keeps, which goes to the trash', async () => {
    const { api, app, files, collection } = await atlas();
    const assets = AssetService.getInstance(app);
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1) });
    const whole = 'atlas-vtt/assets/look-Imp_1798111758236_87o0k7.webp';
    await app.vault.createBinary(whole, png(5));
    const stored = await assets.getAssetById(made.id) as { look?: object };
    await assets.updateAsset(made.id, { look: { ...stored.look, art: { picture: whole, scale: 1.2, x: 0, y: 0 }, over: 'top' } });

    await api.libraryTokens.update(made.id, { image: png(2), look: { ring: 'atlas:oak' } });
    const { look } = await assets.getAssetById(made.id) as { look?: object };
    expect(look).toEqual({ depth: true, ring: 'atlas:oak', over: 'top', background: { picture: expect.any(String), vellum: true, auto: true } });
    expect(files.has(whole)).toBe(false);
  });

  it('never for a token whose background is None, nor for a change that keeps its art and opening', async () => {
    const { api, app, collection } = await atlas();
    const ghost = await api.libraryTokens.create({ collectionId: collection, name: 'Ghost', image: png(1), look: { ring: null } });
    await AssetService.getInstance(app).updateAsset(ghost.id, { look: { ring: 'atlas:oak', background: null }, showRing: true });
    await api.libraryTokens.update(ghost.id, { image: png(2) });
    const imp = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1) });
    await api.libraryTokens.update(imp.id, { name: 'Imp lord', look: { colour: '#b00020', ring: 'atlas:wood' } });
    expect(await backgroundOf(app, 'Ghost')).toBeNull();
    expect(await backgroundOf(app, 'Imp lord')).toMatchObject({ vellum: true, auto: true });
    expect(vellum.render).toHaveBeenCalledTimes(1);
  });

  it('casts no shadow behind art that moves', async () => {
    const { api, collection } = await atlas();
    await api.libraryTokens.create({ collectionId: collection, name: 'Flame', image: apng() });
    expect(shadowOf(0)).toBe(false);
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

  it('keeps the vellum the GM chose where the new one cannot be painted', async () => {
    const { api, app, files, collection } = await atlas();
    const wide = await api.rings.add({ name: 'Wide', picture: png(4), opening: { x: 0, y: 0, radius: 0.5 }, span: 1.4 });
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1), look: { ring: wide.id } });
    const { picture } = await backgroundOf(app, 'Imp');
    await AssetService.getInstance(app).updateAsset(made.id, { look: { ring: wide.id, background: { picture, vellum: '#9a7896' } } });
    vellum.render.mockRejectedValueOnce(new Error('no worker'));
    await api.libraryTokens.update(made.id, { look: null });
    expect((await AssetService.getInstance(app).getAssetById(made.id) as { look?: unknown }).look).toEqual({ background: { picture, vellum: '#9a7896' } });
    expect(files.has(picture)).toBe(true);
  });

  it('is laid over what the GM changed on the token while it was painted', async () => {
    const { api, app, files, collection } = await atlas();
    const assets = AssetService.getInstance(app);
    const wide = await api.rings.add({ name: 'Wide', picture: png(4), opening: { x: 0, y: 0, radius: 0.5 }, span: 1.4 });
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1), look: { ring: wide.id } });
    vellum.hold = true;
    const call = api.libraryTokens.update(made.id, { look: { ring: 'atlas:oak' } });
    await vi.waitFor(() => expect(vellum.paints).toHaveLength(1));
    await assets.updateAsset(made.id, { look: { ring: wide.id, background: { colour: '#102030' }, over: 'top' } });
    vellum.paints[0]!();
    await call;
    expect((await assets.getAssetById(made.id) as { look?: unknown }).look).toEqual({ ring: 'atlas:oak', background: { colour: '#102030' }, over: 'top' });
    expect(vellumFiles(files).every((path) => files.get(path) !== 'vellum 2')).toBe(true);
  });

  it('waits for a vellum the GM chose in the statblock\'s panel, and keeps it, new art shown', async () => {
    const { api, app, collection } = await atlas();
    const assets = AssetService.getInstance(app);
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1), look: { ring: 'atlas:iron' } });
    const token = (): TokenAsset => assets.loadedTokenAssets().find(({ id }) => id === made.id)!;
    const whole = 'atlas-vtt/assets/look-Imp_1798111758236_87o0k7.webp';
    await app.vault.createBinary(whole, png(5));
    await assets.updateAsset(made.id, { look: { ...token().look, art: { picture: whole, scale: 1.2, x: 0, y: 0 } } });
    vellum.hold = true;
    const chosen = changeLibraryLook(app, token(), { vellum: '#9a7896' }, ({ look, showRing }) => setLibraryTokenLook(app, token(), look, showRing));
    await vi.waitFor(() => expect(vellum.paints).toHaveLength(1));
    const call = api.libraryTokens.update(made.id, { image: png(2), look: { ring: 'atlas:oak' } });
    // The GM's vellum is painted last: whatever the call paints meanwhile comes through before it.
    const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));
    await pause();
    for (const paint of vellum.paints.slice(1)) paint();
    await pause();
    vellum.hold = false;
    for (const paint of vellum.paints) paint();
    await Promise.all([chosen, call]);
    expect(token().look).toEqual({ depth: true, ring: 'atlas:oak', background: { picture: expect.any(String), vellum: '#9a7896' } });
  });

  it('is made for the art the token has now where a ring with a background of its own hid it meanwhile', async () => {
    const { api, app, collection } = await atlas();
    const bringing = await api.rings.add({ name: 'Leaf', picture: png(4), background: png(6), opening: { x: 0, y: 0, radius: 0.5 }, span: 1.4 });
    const plain = await api.rings.add({ name: 'Plain', picture: png(4), opening: { x: 0, y: 0, radius: 0.5 }, span: 1.4 });
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1), look: { ring: plain.id } });
    const old = await backgroundOf(app, 'Imp');
    await api.libraryTokens.update(made.id, { look: { ring: bringing.id } });
    await api.libraryTokens.update(made.id, { image: png(2) });
    expect(vellum.render).toHaveBeenCalledTimes(1);
    await api.libraryTokens.update(made.id, { look: { ring: plain.id } });
    expect((await backgroundOf(app, 'Imp')).picture).not.toBe(old.picture);
  });

  it('stays where Atlas unloads once the token it was made anew for is saved', async () => {
    const { api, app, files, collection, unload } = await atlas();
    const assets = AssetService.getInstance(app);
    const wide = await api.rings.add({ name: 'Wide', picture: png(4), opening: { x: 0, y: 0, radius: 0.5 }, span: 1.4 });
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1), look: { ring: wide.id } });
    const update = assets.updateAsset.bind(assets);
    vi.spyOn(assets, 'updateAsset').mockImplementation(async (id, changes) => {
      await update(id, changes);
      if ('look' in changes) unload();
    });
    await expect(api.libraryTokens.update(made.id, { look: { ring: 'atlas:oak' } })).rejects.toThrow('unloaded');
    expect(files.has((await backgroundOf(app, 'Imp')).picture)).toBe(true);
  });

  it('stays where Atlas unloads once the token it was made for is saved', async () => {
    const { api, app, files, collection, unload } = await atlas();
    const assets = AssetService.getInstance(app);
    const add = assets.addTokenAsset.bind(assets);
    vi.spyOn(assets, 'addTokenAsset').mockImplementation(async (token) => {
      const added = await add(token);
      unload();
      return added;
    });
    await expect(api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(1) })).rejects.toThrow('unloaded');
    expect(files.has((await backgroundOf(app, 'Imp')).picture)).toBe(true);
  });
});
