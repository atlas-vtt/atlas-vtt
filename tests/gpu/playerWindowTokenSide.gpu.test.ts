import { afterEach, describe, expect, it, vi } from 'vitest';
import { setPlayerTokenSource } from '../../src/app/characters/playerTokens';
import { requestRender, setBeforeRender } from '../../src/app/pixi/RenderScheduler';
import { withPlayerAudience, type PlayerAudience } from '../../src/app/resources/playerAudienceFields';
import { HP_RESOURCE } from '../../src/app/resources/resourceDefinitions';
import type { ResourceDefinition } from '../../src/app/resources/resourceTypes';
import type { PlayerFrameSource } from '../../src/app/services/PlayerFrameMirror';
import type { Character } from '../../src/app/types';
import { differing, openCullingScene, type CullingScene } from '../helpers/cullingScene';
import { playerWindow, viewOf, type PlayerWindowHarness } from '../helpers/playerFrameView';

vi.mock('events', async () => import('eventemitter3'));

const SIZE = 256;

/** The GM's map at rest, in the GM's own view, mirrored to a player window as Atlas presents it (`frameSourceOf`): at the map's renders. */
async function open(audience: PlayerAudience = 'party'): Promise<{ s: CullingScene; players: PlayerWindowHarness; mirrored(): Uint8ClampedArray; current(): Uint8ClampedArray }> {
  const s = await openCullingScene({ size: SIZE, tokens: 0, pins: 0, world: { width: SIZE, height: SIZE } });
  const { view, app } = s;
  const ui = (view.getTokenRenderer() as unknown as { uiManager: { resourceDefsProvider: () => ResourceDefinition[] } }).uiManager;
  // By default players see the bar on the tokens of their own side alone; the GM sees it on every token
  ui.resourceDefsProvider = () => [withPlayerAudience({ ...HP_RESOURCE }, audience)];
  s.store.getState().addTokens([{ id: 'hero', kind: 'character', imagePath: '', size: 2, x: SIZE / 2, y: SIZE / 2, resources: { hp: { current: 4, max: 10 } } } as Character]);
  await expect.poll(() => {
    s.frames(1);
    return Boolean(view.getTokenRenderer()!.getTokenSprites().hero);
  }).toBe(true);
  const { camera, screen } = viewOf(view.getViewportInstance()!, app.renderer);
  const source: PlayerFrameSource = {
    store: s.store,
    getCamera: camera,
    getScreen: screen,
    canRender: () => true,
    withPlayerSafeFrame: (copy, settings, frame) => view.withPlayerSafeFrame(copy, settings, frame),
    beforeRender: {
      listen: (listener) => setBeforeRender(app, listener),
      requestRender: () => requestRender(app),
      withPlayerSafeFrame: (copy, settings, frame) => view.withPlayerSafeFrame(copy, settings, frame, true),
    },
  };
  // On the map's clock, as a player window's display frames keep pace with the map's
  const players = playerWindow(source, { width: SIZE, height: SIZE, resolution: 1 }, () => app.ticker.lastTime);
  /** What the player window shows once what moves on the map came to rest, through the display frames of its own and the map's. */
  const mirrored = (): Uint8ClampedArray => {
    let last: Uint8ClampedArray | null = null;
    for (let i = 0; i < 100; i++) {
      players.frame();
      s.frames(4);
      const now = players.pixels().slice();
      if (last && differing(now, last) === 0) return now;
      last = now;
    }
    throw new Error('The player window never came to rest');
  };
  /** What the player window would show if it were mirrored anew now. */
  const current = (): Uint8ClampedArray => {
    players.mirror.markStale();
    return mirrored();
  };
  return { s, players, mirrored, current };
}

describe('the player window of an idle map in the GM\'s view', () => {
  const opened: Array<{ s: CullingScene; players: PlayerWindowHarness }> = [];
  afterEach(() => {
    while (opened.length) {
      const { s, players } = opened.pop()!;
      players.mirror.stop();
      s.close();
    }
    setPlayerTokenSource(null);
    vi.restoreAllMocks();
  });

  it('shows and takes away a bar meant for one side as the GM gives the token another side', async () => {
    const scene = await open();
    opened.push(scene);
    const { s, mirrored, current } = scene;
    let before = mirrored();
    for (const side of ['players', 'opponents'] as const) {
      s.store.getState().updateToken('hero', { side });
      await vi.waitFor(() => expect(differing(mirrored(), before)).toBeGreaterThan(500));
      const shown = mirrored();
      expect(differing(shown, current())).toBe(0);
      before = shown;
    }
  });

  it('shows and takes away such a bar as the token is given to a player and taken back', async () => {
    const owned = new Set<string>();
    let tell = (): void => undefined;
    setPlayerTokenSource({ isPlayers: ({ id }) => id !== undefined && owned.has(id), isCharacter: () => false, subscribe: (listener) => { tell = listener; return () => undefined; } });
    const scene = await open();
    opened.push(scene);
    const { mirrored, current } = scene;
    let before = mirrored();
    for (const give of [true, false]) {
      if (give) owned.add('hero');
      else owned.delete('hero');
      tell();
      const shown = mirrored();
      expect(differing(shown, before)).toBeGreaterThan(500);
      expect(differing(shown, current())).toBe(0);
      before = shown;
    }
  });

  it('shows the new value of a bar the GM hides on their own map', async () => {
    const scene = await open('everyone');
    opened.push(scene);
    const { s, mirrored, current } = scene;
    s.store.setState((state) => ({ tokenSettings: { ...state.tokenSettings, hiddenResources: ['hp'] } }));
    const before = mirrored();
    s.store.getState().updateToken('hero', { resources: { hp: { current: 9, max: 10 } } } as Partial<Character>);
    await vi.waitFor(() => expect(differing(mirrored(), before)).toBeGreaterThan(100));
    expect(differing(mirrored(), current())).toBe(0);
  });
});
