// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ViewAtlasStore } from '../../../src/app/storeFactory';
import type { SceneLevel } from '../../../src/app/types/sceneLevelTypes';
import { openStore } from '../../helpers/historyScenes';

vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));

const viewed = vi.hoisted(() => ({ store: null as ViewAtlasStore | null }));
vi.mock('../../../src/app/soundRemote/remoteMapView', () => ({
  remoteMapView: () => (viewed.store ? { getStore: () => viewed.store } : null),
}));

const { companionMenuRows, createTokenAccess, releaseMapWatches } = await import('../../../src/app/api/tokenAccess');
const { tokenMenuItems } = await import('../../../src/app/api/extensionPoints');
const { levelObjects } = await import('../../../src/app/levels/levelObjects');
const { mapTokens } = await import('../../../src/app/tokens/offMap');

/** The workspace is only reached for its events; the map comes from `remoteMapView`. */
const app = { workspace: { on: () => ({}), offref: () => undefined } } as never;

function sceneWithTokens(): { store: ViewAtlasStore; history: () => { pastStates: unknown[] }; ids: string[] } {
  const { store, history } = openStore();
  const ids = store.getState().addTokens([
    { x: 10, y: 20, imagePath: 'art/a.png' },
    { x: 30, y: 40, imagePath: 'art/b.png' },
  ]);
  viewed.store = store;
  return { store, history, ids };
}

afterEach(() => {
  tokenMenuItems.clear();
  viewed.store = null;
  vi.restoreAllMocks();
});

describe('the token half of the companion API', () => {
  it('lists the tokens of the map with their positions', () => {
    const { ids } = sceneWithTokens();
    const listed = createTokenAccess(app).list();
    expect(listed.map((each) => each.id).sort()).toEqual([...ids].sort());
    expect(Object.isFrozen(listed)).toBe(true);
    expect(listed.find((each) => each.id === ids[0])).toMatchObject({ x: 10, y: 20 });
  });

  it('lists and moves only the tokens the GM sees: on the level shown, none kept beside the map', () => {
    const { store, ids } = sceneWithTokens();
    const [shown, upstairs] = ids as [string, string];
    const [beside] = store.getState().addTokens([{ x: 50, y: 60, imagePath: 'art/c.png' }]) as [string];
    const level = (id: string): SceneLevel => ({ id, name: id, elevation: { bottom: 0, top: 10 }, background: null });
    const { objects } = store.getState();
    store.setState({
      levels: [level('ground'), level('upper')],
      viewedLevel: 'ground',
      objects: { ...objects, tokens: { ...objects.tokens, [upstairs]: { ...objects.tokens[upstairs]!, level: 'upper' }, [beside]: { ...objects.tokens[beside]!, offMap: true } } },
    });

    const access = createTokenAccess(app);
    expect(access.list().map((each) => each.id)).toEqual([shown]);
    access.place([{ id: upstairs, x: 1, y: 1 }, { id: beside, x: 2, y: 2 }]);
    expect(store.getState().objects.tokens[upstairs]).toMatchObject({ x: 30, y: 40 });
    expect(store.getState().objects.tokens[beside]).toMatchObject({ x: 50, y: 60 });
  });

  it('has nothing to list when the GM has no map in front', () => {
    viewed.store = null;
    expect(createTokenAccess(app).list()).toEqual([]);
  });

  it('moves several tokens in one call, so tokens that moved together arrive together', () => {
    const { store, ids } = sceneWithTokens();
    createTokenAccess(app).place([
      { id: ids[0]!, x: 100, y: 110 },
      { id: ids[1]!, x: 200, y: 210 },
    ]);
    const { tokens } = store.getState().objects;
    expect(tokens[ids[0]!]).toMatchObject({ x: 100, y: 110 });
    expect(tokens[ids[1]!]).toMatchObject({ x: 200, y: 210 });
  });

  it('records a finished move as one step, so it can be undone', () => {
    const { history, ids } = sceneWithTokens();
    const before = history().pastStates.length;
    createTokenAccess(app).place([{ id: ids[0]!, x: 100, y: 110 }]);
    expect(history().pastStates.length).toBe(before + 1);
  });

  it('records nothing while a token is still moving', () => {
    // The point of `moving`: a companion feeding sixty positions a second
    // would otherwise leave sixty steps in the history.
    const { store, history, ids } = sceneWithTokens();
    const before = history().pastStates.length;
    const access = createTokenAccess(app);
    for (let step = 1; step <= 60; step++) {
      access.place([{ id: ids[0]!, x: step, y: step }], { moving: true });
    }
    expect(history().pastStates.length).toBe(before);
    // Applied all the same: the token is where the last one put it.
    expect(store.getState().objects.tokens[ids[0]!]).toMatchObject({ x: 60, y: 60 });
  });

  it('leaves out a move for a token the map does not hold', () => {
    const { store, ids } = sceneWithTokens();
    createTokenAccess(app).place([
      { id: 'no-such-token', x: 1, y: 2 },
      { id: ids[1]!, x: 300, y: 310 },
    ]);
    expect(store.getState().objects.tokens['no-such-token']).toBeUndefined();
    expect(store.getState().objects.tokens[ids[1]!]).toMatchObject({ x: 300, y: 310 });
  });

  it('leaves out an id that names a property every object has, writing nothing onto them', () => {
    const { store, ids } = sceneWithTokens();
    try {
      createTokenAccess(app).place(['__proto__', 'constructor', 'toString'].map((id) => ({ id, x: 111, y: 222 })));
      expect(({} as { x?: number }).x).toBeUndefined();
      expect((Object as { x?: number }).x).toBeUndefined();
      expect(store.getState().objects.tokens[ids[0]!]).toMatchObject({ x: 10, y: 20 });
    } finally {
      Reflect.deleteProperty(Object.prototype, 'x');
      Reflect.deleteProperty(Object.prototype, 'y');
      Reflect.deleteProperty(Object, 'x');
      Reflect.deleteProperty(Object, 'y');
    }
  });

  it('leaves a token where it was when a coordinate is not a number', () => {
    // A companion reading hardware can produce these while it loses sight of
    // something; neither should reach the store.
    const { store, ids } = sceneWithTokens();
    createTokenAccess(app).place([{ id: ids[0]!, x: Number.NaN, y: 5 }]);
    expect(store.getState().objects.tokens[ids[0]!]).toMatchObject({ x: 10, y: 20 });
  });

  it('stops calling a watch once Atlas unloads, and its own stop then does nothing', () => {
    const { store, ids } = sceneWithTokens();
    const listener = vi.fn();
    const access = createTokenAccess(app);
    const stop = access.onChange(listener);
    access.place([{ id: ids[0]!, x: 1, y: 1 }]);
    const heard = listener.mock.calls.length;
    expect(heard).toBeGreaterThan(0);

    releaseMapWatches();
    access.place([{ id: ids[0]!, x: 2, y: 2 }]);
    expect(listener).toHaveBeenCalledTimes(heard);
    expect(stop).not.toThrow();
    expect(store.getState().objects.tokens[ids[0]!]).toMatchObject({ x: 2, y: 2 });
  });

  it('reports the cell size so a companion can work in cells', () => {
    const { store } = sceneWithTokens();
    const size = store.getState().grid?.size ?? null;
    expect(createTokenAccess(app).cellSize()).toBe(size);
  });
});

describe('the rows a companion adds to a token\'s menu', () => {
  it('hand the plugin the token and those the row acts on, as they are when it is chosen', () => {
    const { store, ids } = sceneWithTokens();
    const [first, second] = ids as [string, string];
    const chosen: { token: { id: string; x: number }; tokens: readonly { id: string }[] }[] = [];
    tokenMenuItems.add({ title: 'Frame this token', icon: 'frame', onClick: (token, tokens) => { chosen.push({ token, tokens }); } });
    tokenMenuItems.add({ title: 'Broken', onClick: () => { throw new Error('a plugin\'s own mistake'); } });
    const tokens = (): ReturnType<typeof mapTokens> => mapTokens(levelObjects(store.getState()));
    const rows = companionMenuRows(tokens, tokens()[first]!, [first, second, 'gone']);
    expect(rows.map((row) => [row.id, row.label, row.icon])).toEqual([['companion-0', 'Frame this token', 'frame'], ['companion-1', 'Broken', undefined]]);

    // The menu stays open while the map changes: the plugin gets the token where it is now.
    store.getState().setTokenPositions([{ id: first, x: 99, y: 20 }]);
    rows[0]!.run();
    expect(chosen[0]!.token).toMatchObject({ id: first, x: 99, y: 20 });
    expect(chosen[0]!.tokens.map((each) => each.id)).toEqual([first, second]);

    // A plugin that throws is reported, and the menu goes on.
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => rows[1]!.run()).not.toThrow();
    expect(errors).toHaveBeenCalledTimes(1);
  });
});
