import { beforeEach, describe, expect, it, vi } from 'vitest';

const assets = vi.hoisted(() => ({
  stored: new Map<string, Record<string, unknown>>(),
  loadedTokenAssets: () => [...assets.stored.values()],
  updateAsset: vi.fn(async (_id: string, _updates: object) => undefined),
  getAssetById: vi.fn(async (id: string): Promise<Record<string, unknown> | null> => assets.stored.get(id) ?? null),
}));
vi.mock('../../src/app/services/AssetService', () => ({ AssetService: { getInstance: () => assets } }));
const history = vi.hoisted(() => ({ untracked: 0 }));
vi.mock('../../src/app/stores/history', () => ({
  runUntracked: (_store: unknown, fn: () => unknown) => {
    history.untracked += 1;
    return fn();
  },
}));

import { mapWithRing, setLibraryTokenRing } from '../../src/app/services/tokenRingSync';
import { resolveShownLook } from '../../src/app/tokenLooks/resolveLook';
import { shownBuiltInRing } from '../../src/app/tokenLooks/builtInRings';

const ART = 'atlas-vtt/assets/Aboleth.webp';
/** Takes the copy a map's text is kept in while it is written (`cutWrites.ts`). */
const device = { loadLocalStorage: (): null => null, saveLocalStorage: (): void => undefined };
const adapterOver = (files: ReadonlyMap<string, string>): object => ({ read: async (path: string): Promise<string> => files.get(path)!, write: async (): Promise<void> => undefined, remove: async (): Promise<void> => undefined });

function mapFile(tokens: Record<string, Record<string, unknown>>): string {
  return JSON.stringify({ version: 4, state: { objects: { tokens } } });
}

describe('a token\'s ring, switched beside its statblock', () => {
  beforeEach(() => {
    assets.updateAsset.mockClear();
    assets.stored.clear();
    history.untracked = 0;
  });

  const ofArt = (token: { imagePath?: string }): boolean => token.imagePath === ART;

  it('frames every token placed with the art in a map file, and leaves the others', () => {
    const written = mapWithRing(mapFile({
      a: { id: 'a', imagePath: ART, showRing: false },
      b: { id: 'b', imagePath: 'other.webp', showRing: false },
    }), ofArt, true);
    const tokens = JSON.parse(written!).state.objects.tokens;
    expect(tokens.a.showRing).toBe(true);
    expect(tokens.b.showRing).toBe(false);
  });

  it('writes no map file whose tokens already show it so', () => {
    expect(mapWithRing(mapFile({ a: { id: 'a', imagePath: ART } }), ofArt, true)).toBeNull();
    expect(mapWithRing(mapFile({ a: { id: 'a', imagePath: ART, showRing: false } }), ofArt, false)).toBeNull();
  });

  it('changes the asset, an open map untracked, and only the closed map files', async () => {
    const updateTokens = vi.fn();
    const store = { getState: () => ({
      isPlayerView: false,
      mapPath: 'open.atlasmap',
      objects: { tokens: { a: { id: 'a', imagePath: ART, showRing: true }, b: { id: 'b', imagePath: 'x.webp' } } },
      updateTokens,
    }) };
    const files = new Map([
      ['open.atlasmap', mapFile({ a: { id: 'a', imagePath: ART } })],
      ['closed.atlasmap', mapFile({ a: { id: 'a', imagePath: ART } })],
    ]);
    const trigger = vi.fn();
    const app = {
      ...device,
      workspace: { getLeavesOfType: () => [{ view: { getStore: () => store } }], trigger },
      vault: {
        getFiles: () => [...files.keys()].map((path) => ({ path, extension: 'atlasmap' })),
        read: async (file: { path: string }) => files.get(file.path)!,
        process: async (file: { path: string }, fn: (text: string) => string) => { files.set(file.path, fn(files.get(file.path)!)); },
        adapter: adapterOver(files),
      },
    } as never;

    assets.stored.set('tok', { id: 'tok', type: 'token', imagePath: ART });
    await setLibraryTokenRing(app, { id: 'tok', imagePath: ART }, null);

    expect(assets.updateAsset).toHaveBeenCalledWith('tok', { showRing: false });
    expect(updateTokens).toHaveBeenCalledWith([{ id: 'a', changes: { showRing: false } }]);
    expect(history.untracked).toBe(1);
    expect(JSON.parse(files.get('closed.atlasmap')!).state.objects.tokens.a.showRing).toBe(false);
    // The open map saves its own state: its file is left to it.
    expect(JSON.parse(files.get('open.atlasmap')!).state.objects.tokens.a.showRing).toBeUndefined();
    expect(trigger).toHaveBeenCalledWith('atlas-vtt:refresh-assets');
  });

  /** An app whose one closed map places the art; counts what reaches the map files. */
  function appWithClosedMap(showRing: boolean): { app: never; reads: () => number; written: () => Record<string, unknown> } {
    const files = new Map([['closed.atlasmap', mapFile({ a: { id: 'a', imagePath: ART, showRing } })]]);
    let reads = 0;
    const app = {
      ...device,
      workspace: { getLeavesOfType: () => [], trigger: vi.fn() },
      vault: {
        getFiles: () => [...files.keys()].map((path) => ({ path, extension: 'atlasmap' })),
        read: async (file: { path: string }) => { reads++; return files.get(file.path)!; },
        process: async (file: { path: string }, fn: (text: string) => string) => { files.set(file.path, fn(files.get(file.path)!)); },
        adapter: adapterOver(files),
      },
    } as never;
    return { app, reads: () => reads, written: () => JSON.parse(files.get('closed.atlasmap')!).state.objects.tokens.a };
  }

  it('changes which ring a library token wears without reading or writing a map file', async () => {
    assets.stored.set('tok', { id: 'tok', type: 'token', imagePath: ART, look: { ring: 'atlas:oak', colour: '#aa0000' } });
    const { app, reads } = appWithClosedMap(true);

    await setLibraryTokenRing(app, { id: 'tok', imagePath: ART }, 'ring_fire');

    expect(assets.updateAsset).toHaveBeenCalledWith('tok', { look: { ring: 'ring_fire', colour: '#aa0000' }, showRing: true });
    expect(reads()).toBe(0);
  });

  it('keeps the switch of placed tokens true for older versions where the ring goes on or off', async () => {
    assets.stored.set('tok', { id: 'tok', type: 'token', imagePath: ART, showRing: false, look: { ring: null } });
    const { app, written } = appWithClosedMap(false);

    await setLibraryTokenRing(app, { id: 'tok', imagePath: ART }, undefined);

    expect(assets.updateAsset).toHaveBeenCalledWith('tok', { look: undefined, showRing: true });
    expect(written().showRing).toBe(true);
  });

  it('switches a token from before looks by its switch alone', async () => {
    assets.stored.set('tok', { id: 'tok', type: 'token', imagePath: ART, showRing: true });
    const { app, written } = appWithClosedMap(true);
    await setLibraryTokenRing(app, { id: 'tok', imagePath: ART }, null);
    expect(assets.updateAsset).toHaveBeenCalledWith('tok', { showRing: false });
    expect(written().showRing).toBe(false);
  });

  it('switches only the placed tokens that follow the library token and wear no ring of their own', async () => {
    const orcA = { id: 'orcA', type: 'token', imagePath: ART, showRing: true };
    const orcB = { id: 'orcB', type: 'token', imagePath: ART, look: { ring: 'atlas:wood' }, showRing: true };
    assets.stored.set('orcA', orcA);
    assets.stored.set('orcB', orcB);
    const tokens = {
      pA: { id: 'pA', imagePath: ART, assetId: 'orcA' },
      pOld: { id: 'pOld', imagePath: ART },
      pB: { id: 'pB', imagePath: ART, assetId: 'orcB', showRing: true },
      pOwn: { id: 'pOwn', imagePath: ART, assetId: 'orcA', look: { ring: 'atlas:oak' }, showRing: true },
    };
    const updateTokens = vi.fn();
    const store = { getState: () => ({ isPlayerView: false, mapPath: 'open.atlasmap', objects: { tokens }, updateTokens }) };
    const files = new Map([['cave.atlasmap', mapFile(tokens)]]);
    const app = {
      ...device,
      workspace: { getLeavesOfType: () => [{ view: { getStore: () => store } }], trigger: vi.fn() },
      vault: {
        getFiles: () => [...files.keys()].map((path) => ({ path, extension: 'atlasmap' })),
        read: async (file: { path: string }) => files.get(file.path)!,
        process: async (file: { path: string }, fn: (text: string) => string) => { files.set(file.path, fn(files.get(file.path)!)); },
        adapter: adapterOver(files),
      },
    } as never;

    await setLibraryTokenRing(app, orcA, null);

    const saved = JSON.parse(files.get('cave.atlasmap')!).state.objects.tokens;
    expect(Object.fromEntries(Object.entries(saved).map(([id, token]) => [id, (token as { showRing?: boolean }).showRing]))).toEqual({ pA: false, pOld: false, pB: true, pOwn: true });
    expect(resolveShownLook(saved.pB, orcB, 'atlas:iron', shownBuiltInRing).ring?.id).toBe('atlas:wood');
    expect(updateTokens).toHaveBeenCalledWith([{ id: 'pA', changes: { showRing: false } }, { id: 'pOld', changes: { showRing: false } }]);
  });
});
