// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import type { Measure } from '../../../src/app/ringPanel/import/importRings';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// Workers and canvases do not exist in jsdom; the conversion itself is covered by the image pipeline's tests.
const converted = vi.hoisted(() => async () => ({ image: new Blob(['converted']), thumbnail: null, preview: null }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertTokenArt: converted, optimizeUpload: converted }));
vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));

const { createAtlasApi } = await import('../../../src/app/api/atlasApi');
const { AssetService } = await import('../../../src/app/services/AssetService');
const { RingLibrary } = await import('../../../src/app/services/rings/RingLibrary');

const FOLDER = 'atlas-vtt/rings';
const ID = 'ring_existing';

function png(mark = 0): ArrayBuffer {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4]);
  bytes[33] = mark;
  return bytes.buffer;
}

const measure = vi.fn<Measure>(async () => ({ found: { opening: { x: 0, y: 0, radius: 0.6 }, span: 1 } }));

const apps: App[] = [];
beforeEach(() => { Reflect.set(AssetService, 'instance', null); });
afterEach(() => {
  for (const app of apps.splice(0)) RingLibrary.forApp(app).destroy();
});

/** Atlas just started: a ring of a plugin's is in the vault, and the rings folder is not read yet. */
async function atStart(): Promise<{ api: AtlasApi; app: App; files: Map<string, string> }> {
  const ring = { format: 1, id: ID, name: 'Gilded', picture: `${ID}-picture.png`, opening: { x: 0, y: 0, radius: 0.6 }, span: 1, colouring: 'recolour', source: 'my-plugin:gilded' };
  const { app, files } = createInMemoryApp({ files: { [`${FOLDER}/${ID}.json`]: JSON.stringify(ring), [`${FOLDER}/${ID}-picture.png`]: 'PNG' } });
  apps.push(app);
  return { api: createAtlasApi(app, () => app, '1.0.0', { openAssetManager: () => undefined, openStartPage: async () => null, measureRing: measure }), app, files };
}

const ownRings = (api: AtlasApi): string[] => api.rings.list().filter((ring) => !ring.builtIn).map((ring) => ring.id);

describe('the rings before Atlas has read the vault\'s', () => {
  it('are listed as far as known, and onChange tells when the rest are there', async () => {
    const { api, app } = await atStart();
    const told = vi.fn();
    api.rings.onChange(told);
    expect(ownRings(api)).toEqual([]);

    await RingLibrary.forApp(app).load();

    expect(told).toHaveBeenCalled();
    expect(ownRings(api)).toEqual([ID]);
  });

  it('are waited for by add, which changes the ring of its source instead of adding a second', async () => {
    const { api, files } = await atStart();
    const added = await api.rings.add({ name: 'Gilded', picture: png(1), source: 'my-plugin:gilded' });
    expect(added.id).toBe(ID);
    expect([...files.keys()].filter((path) => path.endsWith('.json'))).toEqual([`${FOLDER}/${ID}.json`]);
  });

  it('are waited for by update and remove', async () => {
    const { api } = await atStart();
    await expect(api.rings.update(ID, { name: 'Gilt' })).resolves.toMatchObject({ id: ID, name: 'Gilt' });

    const second = await atStart();
    await second.api.rings.remove(ID);
    expect(second.files.has(`${FOLDER}/${ID}.json`)).toBe(false);
  });

  it('are waited for by a look that names one, and an id of no ring is still refused', async () => {
    const { api, app } = await atStart();
    const assets = AssetService.getInstance(app);
    await assets.initialize();
    const collection = (await assets.createCollection('Bestiary')).id;
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Orc', image: png(), look: { ring: ID } });
    expect((await api.libraryTokens.list(collection))[0]).toMatchObject({ id: made.id, look: { ring: ID } });
    await expect(api.libraryTokens.update(made.id, { look: { ring: 'ring_nowhere' } })).rejects.toThrow('names no ring');
  });
});
