import { afterEach, describe, expect, it, vi } from 'vitest';
import { setPlayerTokenSource } from '../../../../src/app/characters/playerTokens';
import type { ObservedStore, SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import type { MapCanvas } from '../../../../src/app/online/gm/mapView.ts';
import { SceneSignal, type SceneChange, type SceneSources } from '../../../../src/app/online/gm/sceneSignal.ts';
import { sceneSources } from '../../../../src/app/online/gm/sceneSources.ts';
import { AssetService } from '../../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../../mocks/inMemoryVault';
import { installLookSource } from '../../../../src/app/tokenLooks/lookSource';
import { resolveShownLook } from '../../../../src/app/tokenLooks/resolveLook';
import { sceneState } from './shareHarness.ts';

function setup(): {
  sources: SceneSources;
  signal: SceneSignal;
  told: SceneChange[];
  listen: () => () => void;
  finishIndex: () => Promise<void>;
  failIndex: (error: Error) => Promise<void>;
} {
  const { app } = createInMemoryApp();
  let resolveIndex: () => void = () => undefined;
  let rejectIndex: (error: Error) => void = () => undefined;
  const index = new Promise<void>((resolve, reject) => {
    resolveIndex = resolve;
    rejectIndex = reject;
  });
  vi.spyOn(AssetService, 'getInstance').mockReturnValue({ initialize: () => index } as unknown as AssetService);

  const state: SceneState = sceneState();
  const store: ObservedStore = {
    getState: () => state,
    setState: () => undefined,
    subscribe: () => () => undefined,
  };
  const renderer = {
    getCanvasAudience: () => ({ onSightChange: () => () => undefined }),
  } as unknown as MapCanvas;

  const sources = sceneSources(app, store, renderer, () => '#112233');
  const signal = new SceneSignal(sources);
  const told: SceneChange[] = [];
  const flush = async (): Promise<void> => {
    await Promise.resolve();
    await Promise.resolve();
  };
  return {
    sources,
    signal,
    told,
    listen: () => signal.listen((change) => told.push(change)),
    finishIndex: async () => {
      resolveIndex();
      await index;
      await flush();
    },
    failIndex: async (error: Error) => {
      rejectIndex(error);
      await index.catch(() => undefined);
      await flush();
    },
  };
}

afterEach(() => {
  setPlayerTokenSource(null);
  vi.restoreAllMocks();
});

describe('online scene sources', () => {
  it('signals an atlas change once the asset index has initialised', async () => {
    const { told, listen, finishIndex } = setup();
    const stop = listen();
    expect(told).toEqual([]);
    await finishIndex();
    expect(told).toEqual(['atlas']);
    stop();
  });

  it('does not fire after unsubscribe if the asset index finishes later', async () => {
    const { sources, finishIndex } = setup();
    const heard = vi.fn();
    const stops = sources.atlas.map((follow) => follow(heard));
    for (const stop of stops) stop();
    await finishIndex();
    expect(heard).not.toHaveBeenCalled();
  });

  it('signals an atlas change when the looks tokens wear change', async () => {
    const { told, listen } = setup();
    const stop = listen();
    let tell: () => void = () => undefined;
    const uninstall = installLookSource({
      shownLook: (token) => resolveShownLook(token, null, null, () => null), defaultRing: () => null, pictureUrl: () => null,
      onChange: (listener) => { tell = () => listener({ all: true, touches: () => true }); return () => undefined; },
    });
    await Promise.resolve();
    told.length = 0;
    tell();
    await Promise.resolve();
    expect(told).toEqual(['atlas']);
    uninstall();
    stop();
  });

  it('signals an atlas change when whose tokens are the players\' changes, which decides their side', async () => {
    const { told, listen } = setup();
    let tell: () => void = () => undefined;
    setPlayerTokenSource({ isPlayers: () => true, isCharacter: () => true, subscribe: (listener) => { tell = listener; return () => undefined; } });
    const stop = listen();
    await Promise.resolve();
    told.length = 0;
    tell();
    await Promise.resolve();
    expect(told).toEqual(['atlas']);
    stop();
  });

  it('ignores an asset index initialisation failure without signalling', async () => {
    const { told, listen, failIndex } = setup();
    const stop = listen();
    await failIndex(new Error('index unavailable'));
    expect(told).toEqual([]);
    stop();
  });
});
