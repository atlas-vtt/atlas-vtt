import { describe, expect, it } from 'vitest';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { getHistoryStore } from '../../src/app/stores/history';
import { FOG_TILE_SCALES, PLAIN_FOG_LOOK, readFogLook, sameFogLook, shownFogLook, type FogLook } from '../../src/app/fog/fogLook';
import { fogArtRect, vaultFogPictures } from '../../src/app/pixi/fog/FogArt';
import { sceneToFile } from '../../src/app/resources/resourceFileFormat';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

const SCENE = 'atlas-vtt/collections/default/Crypt.atlasmap';
const PICTURE = 'art/ritual circle.png';
const STRETCHED: FogLook = { kind: 'picture', path: PICTURE, fit: { mode: 'stretch' } };

function sceneFile(state: Record<string, unknown>): string {
  return JSON.stringify({
    version: 4,
    state: { schema: 'atlas-vtt', version: 4, mapPath: SCENE, background: null, grid: null, objects: {}, camera: { x: 0, y: 0, scale: 1 }, ...state },
  });
}

async function load(vault: InMemoryApp, content: string): Promise<ReturnType<typeof createViewAtlasStore>> {
  vault.files.set(SCENE, content);
  const store = createViewAtlasStore(vault.app, `fog-look-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.getState().setMapPath(SCENE);
  await store.rehydrateFromFile();
  return store;
}

function saved(store: ReturnType<typeof createViewAtlasStore>): Record<string, unknown> {
  store.setState({ persistenceEnabled: true });
  const state = store.persist.getOptions().partialize!(store.getState()) as object;
  return JSON.parse(JSON.stringify(sceneToFile(state))) as Record<string, unknown>;
}

describe('the fog\'s look', () => {
  it('is plain where a scene\'s file holds none, as every scene from before fog pictures', async () => {
    const store = await load(createInMemoryApp(), sceneFile({}));
    expect(store.getState().fogLook).toEqual(PLAIN_FOG_LOOK);
    expect(saved(store)).not.toHaveProperty('fogLook');
  });

  it('reads a picture stretched over the map or tiled at its scale', () => {
    expect(readFogLook({ picture: PICTURE, fit: 'stretch' })).toEqual(STRETCHED);
    expect(readFogLook({ picture: PICTURE, fit: 'tile', scale: 2.5 })).toEqual({ kind: 'picture', path: PICTURE, fit: { mode: 'tile', scale: 2.5 } });
    // A fit Atlas does not know stretches; a scale out of reach is held within it
    expect(readFogLook({ picture: PICTURE, fit: 'mirror' })).toEqual(STRETCHED);
    expect(readFogLook({ picture: PICTURE, fit: 'tile', scale: 500 })).toEqual({ kind: 'picture', path: PICTURE, fit: { mode: 'tile', scale: FOG_TILE_SCALES.max } });
    expect(readFogLook({ picture: PICTURE, fit: 'tile', scale: 'large' })).toEqual({ kind: 'picture', path: PICTURE, fit: { mode: 'tile', scale: 1 } });
  });

  it('reads as plain what names no picture', () => {
    for (const stored of [undefined, null, 'plain', 4, {}, { picture: '' }, { picture: '   ' }, { picture: 7, fit: 'tile' }, { kind: 'picture', path: PICTURE }]) {
      expect(readFogLook(stored)).toEqual(PLAIN_FOG_LOOK);
    }
  });

  it('is plain where the picture is no longer in the vault', () => {
    const vault = createInMemoryApp({ files: { [PICTURE]: 'png bytes' } });
    const { exists } = vaultPictures(vault);
    expect(shownFogLook(STRETCHED, exists)).toEqual(STRETCHED);
    vault.files.delete(PICTURE);
    expect(shownFogLook(STRETCHED, exists)).toEqual(PLAIN_FOG_LOOK);
    expect(shownFogLook(PLAIN_FOG_LOOK, exists)).toEqual(PLAIN_FOG_LOOK);
  });

  it('reads no picture where the vault has none', async () => {
    const vault = createInMemoryApp();
    await expect(vaultPictures(vault).load(PICTURE)).resolves.toBeNull();
  });

  it('is saved with the scene without an undo step, and read back as it was', async () => {
    const vault = createInMemoryApp();
    const store = await load(vault, sceneFile({}));
    const history = getHistoryStore(store)!;
    const steps = history.getState().pastStates.length;
    const tiled: FogLook = { kind: 'picture', path: PICTURE, fit: { mode: 'tile', scale: 0.5 } };

    store.getState().setFogLook(tiled);
    expect(history.getState().pastStates.length).toBe(steps);
    const file = saved(store);
    expect(file.fogLook).toEqual({ picture: PICTURE, fit: 'tile', scale: 0.5 });

    const reloaded = await load(vault, JSON.stringify({ version: 4, state: file }));
    expect(reloaded.getState().fogLook).toEqual(tiled);
    reloaded.getState().setFogLook(PLAIN_FOG_LOOK);
    expect(saved(reloaded)).not.toHaveProperty('fogLook');
  });

  it('is left behind by the next scene a view loads', async () => {
    const store = await load(createInMemoryApp(), sceneFile({ fogLook: { picture: PICTURE, fit: 'stretch' } }));
    expect(store.getState().fogLook).toEqual(STRETCHED);
    store.getState().clearMapState();
    expect(store.getState().fogLook).toEqual(PLAIN_FOG_LOOK);
  });

  it('tells looks apart by what they draw', () => {
    expect(sameFogLook(STRETCHED, { kind: 'picture', path: PICTURE, fit: { mode: 'stretch' } })).toBe(true);
    expect(sameFogLook(STRETCHED, PLAIN_FOG_LOOK)).toBe(false);
    expect(sameFogLook(STRETCHED, { kind: 'picture', path: 'art/other.png', fit: { mode: 'stretch' } })).toBe(false);
    expect(sameFogLook({ kind: 'picture', path: PICTURE, fit: { mode: 'tile', scale: 1 } }, { kind: 'picture', path: PICTURE, fit: { mode: 'tile', scale: 2 } })).toBe(false);
  });

  it('lays a stretched picture over the map, and a tiled one from the map\'s corner at its scale', () => {
    const map = { x: 100, y: 50, width: 2000, height: 1000 };
    expect(fogArtRect({ mode: 'stretch' }, map, { width: 64, height: 32 })).toEqual([100, 50, 2000, 1000]);
    expect(fogArtRect({ mode: 'tile', scale: 2 }, map, { width: 64, height: 32 })).toEqual([100, 50, 128, 64]);
  });
});

function vaultPictures(vault: InMemoryApp): ReturnType<typeof vaultFogPictures> {
  const store = createViewAtlasStore(vault.app, `fog-look-vault-${Math.random()}`);
  store.setState({ plugin: { app: vault.app } as never });
  return vaultFogPictures(store, () => null);
}
