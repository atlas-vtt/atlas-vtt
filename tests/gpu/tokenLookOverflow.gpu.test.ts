import { Container, RenderTexture } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { footprintRingOf } from '../../src/app/pixi/token-renderer/tokenArtwork';
import { getTokenRingOuterDiameter } from '../../src/app/pixi/token-renderer/tokenRingMetrics';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../../src/app/pixi/token-renderer/tokenSizing';
import type { TokenEntity } from '../../src/app/types';
import type { PlayerFrame } from '../../src/app/types/playerFrame';
import type { ShownLook } from '../../src/app/tokenLooks/shownLook';
import { fogRectangle } from '../helpers/fogOperations';
import { installTestLooks, ownRing, PLAIN_LOOK, wingedRingPicture, type TestLooks } from '../helpers/lookFixtures';
import { openMapView, type MapView } from '../helpers/mapView';

vi.mock('events', async () => import('eventemitter3'));

/**
 * Wings drawn past a token's square are cut where all token art is: at walls and fog the players do not see past, and
 * not at all for a token the players do not see. Pictures of the players' frame with the wings and without them are
 * the same there, and differ where the players see.
 */

const SIZE = 256;
const CELL = 40;
const FRAME: PlayerFrame = { width: SIZE, height: SIZE, resolution: 1, antialias: false, centerX: SIZE / 2, centerY: SIZE / 2, scale: 1 };
/** A ring three squares wide, yellow to its edge but for its opening. */
const WINGS: ShownLook = { ...PLAIN_LOOK, ring: ownRing('wings.png', { span: 3, opening: { x: 0, y: 0, radius: 0.3 } }) };
/** A wall down the map at x = 128: the hero's side lies left of it. */
const WALL_X = 128;

interface Box { x0: number; x1: number; y0: number; y1: number }

/** How many pixels of `box` differ between two pictures of the pane. */
function differIn(a: Uint8ClampedArray, b: Uint8ClampedArray, { x0, x1, y0, y1 }: Box): number {
  let count = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = (y * SIZE + x) * 4;
      if (Math.abs(a[o]! - b[o]!) + Math.abs(a[o + 1]! - b[o + 1]!) + Math.abs(a[o + 2]! - b[o + 2]!) > 6) count++;
    }
  }
  return count;
}

interface Scene extends MapView {
  looks: TestLooks;
  /** The players' frame as the player window draws it. */
  players(): Uint8ClampedArray;
  /** The GM's canvas. */
  gm(): Uint8ClampedArray;
  /** Gives `id` wide wings and waits until its sprite shows them. */
  wear(id: string, look: ShownLook): Promise<void>;
}

async function open(tokens: TokenEntity[], fog = false): Promise<Scene> {
  const looks = installTestLooks();
  looks.files.set('wings.png', wingedRingPicture('#ffdc00', 0.3));
  const map = await openMapView({ size: SIZE, floor: 0x6a6a6a, cell: CELL });
  const { view, app, store, settings } = map;
  store.getState().addObject('walls', { type: 'solid', p1: { x: WALL_X, y: -40 }, p2: { x: WALL_X, y: SIZE + 40 } });
  store.setState((state) => ({
    lighting: { ...state.lighting, enabled: true, ambient: 1 },
    objects: { ...state.objects, ...(fog && { fog: { left: fogRectangle({ id: 'left', x: 0, y: 0, width: 46, height: 110 }) } }) },
  }));
  const hero = { id: 'hero', kind: 'token', imagePath: '', size: 1, x: 60, y: 140, vision: { enabled: true } } as TokenEntity;
  store.getState().addTokens([hero, ...tokens]);
  const ids = [hero, ...tokens].map(({ id }) => id);
  await expect.poll(() => ids.every((id) => view.getTokenRenderer()?.getTokenSprites()[id] instanceof Container), { timeout: 20_000 }).toBe(true);
  const target = RenderTexture.create({ width: SIZE, height: SIZE });
  let time = performance.now();
  const frames = (count = 4): void => {
    for (let i = 0; i < count; i++) app.ticker.update((time += 16));
  };
  frames();
  return {
    ...map,
    looks,
    players: () => {
      frames();
      const composed = document.createElement('canvas');
      composed.width = composed.height = SIZE;
      const context = composed.getContext('2d')!;
      view.withPlayerSafeFrame((piece) => context.drawImage(piece.image, piece.x, piece.y, piece.width, piece.height, piece.left, piece.top, piece.width, piece.height), settings.get('localPlayerView'), FRAME);
      return context.getImageData(0, 0, SIZE, SIZE).data;
    },
    gm: () => {
      frames();
      app.renderer.render({ container: app.stage, target, clear: true });
      return new Uint8ClampedArray(app.renderer.extract.pixels({ target }).pixels);
    },
    wear: async (id, look) => {
      looks.set(id, look);
      // Three squares wide once the wings' picture is in.
      await expect.poll(() => view.getTokenRenderer()?.getTokenSprites()[id]?.getLocalBounds().maxX ?? 0).toBeGreaterThan(CELL);
      frames();
    },
    destroy: () => {
      target.destroy(true);
      map.destroy();
      looks.restore();
    },
  };
}

const token = (id: string, x: number, y: number): TokenEntity => ({ id, kind: 'token', imagePath: '', size: 1, x, y } as TokenEntity);

describe('a token\'s wings past its square', () => {
  const scenes: Scene[] = [];
  afterEach(() => {
    while (scenes.length) scenes.pop()!.destroy();
  });

  it('show where the players see, and not past a wall into ground they do not see', async () => {
    const s = await open([token('winged', 100, 60)]);
    scenes.push(s);
    const plain = s.players();
    const plainGm = s.gm();
    await s.wear('winged', WINGS);
    const winged = s.players();
    // Left of the wall, around the token: the wings.
    const seen: Box = { x0: 50, x1: 78, y0: 30, y1: 90 };
    expect(differIn(winged, plain, seen)).toBeGreaterThan(400);
    // Right of the wall the GM sees them, the players nothing of them.
    const beyond: Box = { x0: WALL_X + 4, x1: 158, y0: 30, y1: 90 };
    expect(differIn(s.gm(), plainGm, beyond)).toBeGreaterThan(400);
    expect(differIn(winged, plain, beyond)).toBe(0);
  });

  it('show nothing of a token the players do not see, though they reach into ground the players see', async () => {
    const s = await open([token('lurker', 160, 200)]);
    scenes.push(s);
    const plain = s.players();
    const plainGm = s.gm();
    await s.wear('lurker', WINGS);
    // Left of the wall the wings reach into what the hero sees.
    const reach: Box = { x0: 104, x1: WALL_X - 3, y0: 160, y1: 240 };
    expect(differIn(s.gm(), plainGm, reach)).toBeGreaterThan(400);
    expect(differIn(s.players(), plain, { x0: 0, x1: SIZE, y0: 0, y1: SIZE })).toBe(0);
  });

  it('are covered by fog the players have not cleared', async () => {
    const s = await open([token('winged', 100, 60)], true);
    scenes.push(s);
    const plain = s.players();
    await s.wear('winged', WINGS);
    const winged = s.players();
    expect(differIn(winged, plain, { x0: 0, x1: 36, y0: 30, y1: 90 })).toBe(0);
    expect(differIn(winged, plain, { x0: 50, x1: 78, y0: 30, y1: 90 })).toBeGreaterThan(400);
  });

  it('take no clicks, and leave the footprint to selection; culling draws a token whose wings alone are in view', async () => {
    const s = await open([token('winged', 100, 60), token('edge', 296, 140)]);
    scenes.push(s);
    await s.wear('winged', WINGS);
    const renderer = s.view.getTokenRenderer()!;
    expect(renderer.hitTestTokens(100, 60)).toBe('winged');
    expect(renderer.hitTestTokens(100 + 45, 60)).toBeNull();
    expect(renderer.hitTestTokens(100, 60 - 45)).toBeNull();
    const group = renderer.getTokenSprites().winged!;
    expect(footprintRingOf(group)).toBeCloseTo(getTokenRingOuterDiameter(computeTokenPixelSize(CELL, 1), computeTokenStrokeWidth(CELL)));
    // The edge token's square lies past the pane's right side (256); its wings reach into it, and the culler, which
    // asks where tokens are drawn, finds it there.
    const wingsInView = { minX: 240, minY: 130, maxX: 242, maxY: 150 };
    const before = s.gm();
    expect(renderer.tokensNear(wingsInView)).not.toContain('edge');
    await s.wear('edge', WINGS);
    expect(renderer.tokensNear(wingsInView)).toContain('edge');
    expect(renderer.getTokenSprites().edge!.renderable).toBe(true);
    expect(differIn(s.gm(), before, { x0: 240, x1: SIZE, y0: 100, y1: 180 })).toBeGreaterThan(400);
  });
});
