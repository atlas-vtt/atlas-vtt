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
// A video's first frame stands for it where vellum is painted; jsdom plays no video.
vi.mock('../../../src/app/pixi/mosaicCanvas/video/videoPoster', () => ({ videoPosterBlob: async () => new Blob(['poster']) }));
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
const webm = (): ArrayBuffer => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]).buffer;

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

/** The pictures of looks in Atlas's assets folder: what is not a token's art or thumbnail. */
const lookFiles = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/') && !/converted|thumbnail/.test(files.get(path) ?? '')).sort();

describe('the look of a library token', () => {
  it('is stored with its pictures written once, listed with its size, and replaced field by field', async () => {
    const { api, files, collection } = await atlas();
    const mask = png(1);
    const made = await api.libraryTokens.create({
      collectionId: collection, name: 'Wyvern', image: png(), size: 2,
      look: { ring: 'atlas:oak', colour: '#AA2200', over: { mask }, effects: [{ picture: png(2), animation: webm(), span: 2.5, at: 'behind', tint: true }] },
    });
    const [listed] = await api.libraryTokens.list(collection);
    expect(listed).toMatchObject({ id: made.id, size: 2, look: { ring: 'atlas:oak', colour: '#aa2200', effects: [{ span: 2.5, at: 'behind', tint: true }] } });
    expect(Object.isFrozen(listed!.look) && Object.isFrozen(listed!.look!.effects![0])).toBe(true);
    expect(lookFiles(files)).toHaveLength(3);
    const maskPath = (listed!.look!.over as { mask: string }).mask;
    expect(files.has(maskPath)).toBe(true);

    await api.libraryTokens.update(made.id, { look: { colour: null, background: { gradient: ['#112233', '#445566'] }, effects: [] } });
    const [changed] = await api.libraryTokens.list(collection);
    expect(changed!.look).toEqual({ ring: 'atlas:oak', over: { mask: maskPath }, background: { gradient: ['#112233', '#445566'] }, effects: [] });

    await api.libraryTokens.update(made.id, { look: null });
    expect((await api.libraryTokens.list(collection))[0]!.look).toBeUndefined();
  });

  it('refuses a look that is none, writing no picture and no token', async () => {
    const { api, files, collection } = await atlas();
    const refused = [
      { ring: 'ring_nowhere' }, { colour: 'red' }, { art: { picture: png(), scale: 9, x: 0, y: 0 } },
      { effects: Array.from({ length: 5 }, () => ({ picture: png(), span: 1, at: 'front' })) }, { over: 'bottom' }, { wings: true },
      { background: { picture: new ArrayBuffer(4) } },
    ];
    for (const look of refused) await expect(api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), look: look as never })).rejects.toThrow('libraryTokens.create: look');
    await expect(api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), size: 3 })).rejects.toThrow('size');
    expect(await api.libraryTokens.list(collection)).toEqual([]);
    expect(lookFiles(files)).toEqual([]);
  });

  it('takes back the pictures of a token that Atlas unloaded before it was recorded', async () => {
    const { api, files, collection, unload } = await atlas();
    convert.mockImplementationOnce(async () => {
      unload();
      return { image: new Blob(['converted']), thumbnail: new Blob(['thumbnail']), preview: null };
    });
    await expect(api.libraryTokens.create({ collectionId: collection, name: 'Late', image: png(), look: { over: { mask: png(5) } } })).rejects.toThrow('unloaded');
    expect(lookFiles(files)).toEqual([]);
  });
});

describe('the look of a placed token', () => {
  function placed(): { store: ViewAtlasStore; history: () => { pastStates: unknown[] }; ids: string[] } {
    const { store, history } = openStore();
    const ids = store.getState().addTokens([{ x: 10, y: 20, imagePath: 'art/a.png' }, { x: 30, y: 40, imagePath: 'art/b.png' }]);
    viewed.store = store;
    return { store, history, ids };
  }

  it('lists what was changed on each token, and sets the live colour of several in one undo step', async () => {
    const { api } = await atlas();
    const { store, history, ids } = placed();
    const steps = history().pastStates.length;
    api.tokens.setColour([...ids, 'gone'], '#FF0000');
    expect(history().pastStates.length).toBe(steps + 1);
    expect(api.tokens.list().map((token) => token.ringColour)).toEqual(['#ff0000', '#ff0000']);
    expect(api.tokens.list()[0]).toMatchObject({ imagePath: 'art/a.png', look: {} });
    api.tokens.setColour([ids[0]!], null);
    expect(store.getState().objects.tokens[ids[0]!]!.ringColor).toBeUndefined();
    expect(() => api.tokens.setColour(ids, 'blue')).toThrow('tokens.setColour');
  });

  it('changes one copy\'s look in one undo step, keeps calls at once, and goes back to its library token\'s', async () => {
    const { api, files } = await atlas();
    const { store, history, ids } = placed();
    const id = ids[0]!;
    const steps = history().pastStates.length;
    await Promise.all([
      api.tokens.setLook(id, { ring: null, effects: [{ picture: png(3), span: 1.5, at: 'front' }] }),
      api.tokens.setLook(id, { background: { colour: '#000000' } }),
    ]);
    const token = store.getState().objects.tokens[id]!;
    expect(token.look).toMatchObject({ ring: null, background: { colour: '#000000' }, effects: [{ span: 1.5, at: 'front' }] });
    expect(token.showRing).toBe(false);
    expect(history().pastStates.length).toBe(steps + 2);
    expect(files.has(token.look!.effects![0]!.picture)).toBe(true);

    await api.tokens.setLook(id, null);
    expect(store.getState().objects.tokens[id]!.look).toBeUndefined();
    await expect(api.tokens.setLook(id, { ring: 7 } as never)).rejects.toThrow('tokens.setLook');
  });

  it('keeps no picture of a call whose map went while it was written', async () => {
    const { api, files } = await atlas();
    const { ids } = placed();
    const call = api.tokens.setLook(ids[0]!, { over: { mask: png(4) } });
    viewed.store = null;
    await call;
    expect(lookFiles(files)).toEqual([]);
  });
});

describe('a look field handed in as undefined', () => {
  it('is left out, as every other call of the API takes it, on a library token and a placed one', async () => {
    const { api, collection } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Orc', image: png(), look: { ring: 'atlas:oak', colour: undefined, background: undefined, art: undefined, over: undefined, effects: undefined } });
    await api.libraryTokens.update(made.id, { look: { ring: undefined, colour: '#ff0000' } });
    expect((await api.libraryTokens.list(collection))[0]!.look).toEqual({ ring: 'atlas:oak', colour: '#ff0000' });

    const { store } = openStore();
    viewed.store = store;
    const [id] = store.getState().addTokens([{ x: 0, y: 0, imagePath: 'art/a.png' }]);
    await api.tokens.setLook(id!, { ring: undefined, colour: '#00ff00', background: { picture: undefined, colour: '#000000' } as never });
    expect(store.getState().objects.tokens[id!]!.look).toEqual({ colour: '#00ff00', background: { colour: '#000000' } });
  });
});

describe('an empty list of effects and null', () => {
  it('differ on a placed token: the empty list hides its library token\'s effects, null goes back to them', async () => {
    const { api, app, collection } = await atlas();
    const { resolveShownLook } = await import('../../../src/app/tokenLooks/resolveLook');
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), look: { effects: [{ picture: png(6), span: 1.5, at: 'behind' }] } });
    const library = (await AssetService.getInstance(app).getAssetById(made.id)) as { look?: never };
    const { store } = openStore();
    viewed.store = store;
    const [id] = store.getState().addTokens([{ x: 0, y: 0, imagePath: made.imagePath, assetId: made.id }]);
    const shown = (): unknown[] => resolveShownLook(store.getState().objects.tokens[id!]!, library, 'atlas:iron', () => null).effects;
    expect(shown()).toHaveLength(1);

    await api.tokens.setLook(id!, { effects: [] });
    expect(shown()).toEqual([]);

    await api.tokens.setLook(id!, { effects: null });
    expect(shown()).toHaveLength(1);
  });

  it('differ on a library token too: the empty list is stored, null takes its own away', async () => {
    const { api, collection } = await atlas();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), look: { ring: 'atlas:oak', effects: [{ picture: png(6), span: 1.5, at: 'behind' }] } });
    await api.libraryTokens.update(made.id, { look: { effects: [] } });
    expect((await api.libraryTokens.list(collection))[0]!.look).toEqual({ ring: 'atlas:oak', effects: [] });
    await api.libraryTokens.update(made.id, { look: { effects: null } });
    expect((await api.libraryTokens.list(collection))[0]!.look).toEqual({ ring: 'atlas:oak' });
  });
});

it('hands `over: null` back as it was read: the art stays inside the ring where its library token\'s rises over it', async () => {
  const { api, app, collection } = await atlas();
  const { resolveShownLook } = await import('../../../src/app/tokenLooks/resolveLook');
  const made = await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), look: { over: 'top' } });
  const library = (await AssetService.getInstance(app).getAssetById(made.id)) as { look?: never };
  const { store } = openStore();
  viewed.store = store;
  // As the ring panel stores "Inside" on a copy.
  const [id] = store.getState().addTokens([{ x: 0, y: 0, imagePath: made.imagePath, assetId: made.id, look: { over: null } }]);
  const shown = (): unknown => resolveShownLook(store.getState().objects.tokens[id!]!, library, 'atlas:iron', () => null).over;
  expect(shown()).toBeNull();

  const { over } = api.tokens.list()[0]!.look!;
  await api.tokens.setLook(id!, { over: over as null, colour: '#102030' });
  expect(shown()).toBeNull();

  await api.tokens.setLook(id!, null);
  expect(shown()).toEqual({ kind: 'top' });
});

describe('the pictures a look of a library token lets go', () => {
  it('go to the trash where Atlas wrote them for it and nothing else shows them; one picked from the vault stays', async () => {
    const { api, app, files, collection } = await atlas();
    await app.vault.createBinary('Art/mask.png', png(8));
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), look: { over: { mask: png(3) }, background: { picture: { path: 'Art/mask.png' } } } });
    const [before] = await api.libraryTokens.list(collection);
    const written = (before!.look!.over as { mask: string }).mask;
    expect(files.has(written)).toBe(true);

    await api.libraryTokens.update(made.id, { look: { over: { mask: png(4) }, background: null } });

    const [after] = await api.libraryTokens.list(collection);
    expect(files.has((after!.look!.over as { mask: string }).mask)).toBe(true);
    expect(files.has(written)).toBe(false);
    expect(files.has('Art/mask.png')).toBe(true);
  });
});

describe('the pictures of a look', () => {
  /** A PNG that moves (APNG): its animation chunk comes before its image data. */
  const apng = (): ArrayBuffer => {
    const bytes = new Uint8Array(new ArrayBuffer(53));
    bytes.set(new Uint8Array(png(), 0, 33));
    bytes.set([0, 0, 0, 8, 0x61, 0x63, 0x54, 0x4c, 0, 0, 0, 2, 0, 0, 0, 0], 33);
    return bytes.buffer;
  };

  it('take a still in every slot that asks for one, handed in or in the vault, writing nothing for a refused look', async () => {
    const { api, app, files, collection } = await atlas();
    await app.vault.createBinary('Art/moving.png', apng());
    await app.vault.createBinary('Art/moving.webm', webm());
    for (const picture of [webm(), apng(), { path: 'Art/moving.png' }, { path: 'Art/moving.webm' }]) {
      for (const [look, field] of [
        [{ background: { picture } }, 'look.background.picture'],
        [{ over: { mask: picture } }, 'look.over.mask'],
        [{ effects: [{ picture, span: 1, at: 'front' }] }, 'look.effects[0].picture'],
      ] as const) {
        await expect(api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), look: look as never })).rejects.toThrow(`${field} is a moving picture`);
      }
    }
    expect(await api.libraryTokens.list(collection)).toEqual([]);
    expect(lookFiles(files)).toEqual([]);
  });

  it('take a moving picture as an effect\'s animation and as the art', async () => {
    const { api, collection } = await atlas();
    await api.libraryTokens.create({
      collectionId: collection, name: 'Imp', image: png(),
      look: { art: { picture: webm(), scale: 1, x: 0, y: 0 }, effects: [{ picture: png(2), animation: apng(), span: 1, at: 'front' }] },
    });
    expect((await api.libraryTokens.list(collection))[0]!.look).toMatchObject({ art: { scale: 1 }, effects: [{ span: 1 }] });
  });
});
