import { Rectangle, type Container, type RenderGroup } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PinRenderer } from '../../src/app/pixi/PinRenderer';
import { ViewCuller } from '../../src/app/pixi/viewCulling/ViewCuller';
import { frameView } from '../../src/app/services/playerFrameDemand';
import { PlayerWindowService } from '../../src/app/services/PlayerWindowService';
import { withPlayerAudience, type PlayerAudience } from '../../src/app/resources/playerAudienceFields';
import { HP_RESOURCE } from '../../src/app/resources/resourceDefinitions';
import type { ResourceDefinition } from '../../src/app/resources/resourceTypes';
import type { Character, NotePin, TokenEntity } from '../../src/app/types';
import type { PlayerFrame } from '../../src/app/types/playerFrame';
import { differing, openCullingScene, type CullingScene } from '../helpers/cullingScene';

vi.mock('events', async () => import('eventemitter3'));

const SIZE = 256;
const WORLD = { width: 3000, height: 3000 };
/** A players' frame of the pane's size far from where the GM looks, framing 1024 world pixels a side. */
const ELSEWHERE: PlayerFrame = { width: SIZE, height: SIZE, resolution: 1, antialias: false, centerX: 2300, centerY: 2200, scale: 0.25 };

/** What a players' frame of `frame` shows, composed from its pieces. */
function playersPixels(s: CullingScene, frame: PlayerFrame): Uint8ClampedArray {
  const composed = document.createElement('canvas');
  composed.width = frame.width;
  composed.height = frame.height;
  const context = composed.getContext('2d')!;
  s.view.withPlayerSafeFrame((piece) => context.drawImage(piece.image, piece.x, piece.y, piece.width, piece.height, piece.left, piece.top, piece.width, piece.height), s.settings.get('localPlayerView'), frame);
  return context.getImageData(0, 0, frame.width, frame.height).data;
}

/** Points the camera at (`x`, `y`) at `zoom`, and lets the view draw it. */
function look(s: CullingScene, x: number, y: number, zoom: number): void {
  const viewport = s.view.getViewportInstance()!;
  viewport.setZoom(zoom, true);
  viewport.moveCenter(x, y);
  s.frames(2);
}

/** Counts how often each render group's list of instructions is built anew while `run` runs. */
function rebuilds(s: CullingScene, run: () => void): number {
  const system = (s.app.renderer as unknown as { renderGroup: { _buildInstructions(group: RenderGroup, pipes: unknown): void } }).renderGroup;
  const build = vi.spyOn(system, '_buildInstructions');
  try {
    run();
    return build.mock.calls.length;
  } finally {
    build.mockRestore();
  }
}

describe('a map view that draws only what its pictures may show', () => {
  const scenes: CullingScene[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    while (scenes.length) scenes.pop()!.close();
  });

  async function open(): Promise<CullingScene> {
    const s = await openCullingScene({ size: SIZE, tokens: 120, pins: 40, world: WORLD });
    scenes.push(s);
    return s;
  }

  it('draws the GM\'s view as a view without a culler does, at three places and zooms', async () => {
    const s = await open();
    for (const [x, y, zoom] of [[128, 128, 1], [1500, 1400, 0.5], [2600, 700, 2]] as const) {
      look(s, x, y, zoom);
      expect(s.culledTokens().length).toBeGreaterThan(40);
      const culled = s.pixels();
      expect(differing(culled, s.withoutCulling(() => s.pixels()))).toBe(0);
    }
  });

  it('draws the player window\'s frame elsewhere as without a culler, from the drawn area while it is live and lent for one render while it is not', async () => {
    const s = await open();
    look(s, 300, 300, 1);
    const inFrame = (): string[] => s.ids.filter((id) => {
      const token = s.store.getState().objects.tokens[id]!;
      const { rect } = frameView(ELSEWHERE);
      return token.x > rect.x && token.x < rect.x + rect.width && token.y > rect.y && token.y < rect.y + rect.height;
    });
    expect(inFrame().length).toBeGreaterThan(0);
    expect(inFrame().every((id) => s.culledTokens().includes(id))).toBe(true);
    // Not live: the frame is a picture of a part the area leaves out, drawn for it alone.
    const lent = playersPixels(s, ELSEWHERE);
    expect(inFrame().every((id) => s.culledTokens().includes(id))).toBe(true);
    expect(differing(lent, s.withoutCulling(() => playersPixels(s, ELSEWHERE)))).toBe(0);
    // Live: the area holds the frame, so its tokens are drawn before any picture asks.
    vi.spyOn(PlayerWindowService, 'getInstance').mockReturnValue({ mirrors: () => true, liveFrameOf: () => ELSEWHERE } as unknown as PlayerWindowService);
    s.frames(2);
    expect(inFrame().some((id) => s.culledTokens().includes(id))).toBe(false);
    expect(differing(playersPixels(s, ELSEWHERE), lent)).toBe(0);
  });

  it('draws every token in a picture of the whole scene', async () => {
    const s = await open();
    look(s, 300, 300, 1);
    const scene = (): Uint8Array | Uint8ClampedArray => {
      const viewport = s.view.getViewportInstance()!;
      const texture = s.app.renderer.generateTexture({ target: viewport, frame: new Rectangle(0, 0, WORLD.width, WORLD.height), resolution: 0.1 });
      try {
        return s.app.renderer.extract.pixels(texture).pixels;
      } finally {
        texture.destroy(true);
      }
    };
    const whole = s.view.captureSceneFrame({ x: 0, y: 0, width: WORLD.width, height: WORLD.height, resolution: 0.1 }, scene);
    const without = s.withoutCulling(() => s.view.captureSceneFrame({ x: 0, y: 0, width: WORLD.width, height: WORLD.height, resolution: 0.1 }, scene));
    expect(differing(whole, without)).toBe(0);
    // The picture lacks the tokens left out when it is rendered past the capture: the capture brought them.
    expect(differing(whole, scene())).toBeGreaterThan(1000);
    expect(s.culledTokens().length).toBeGreaterThan(80);
  });

  it('shows the tokens of the place the camera jumped to in the first frame after the jump', async () => {
    const s = await open();
    look(s, 300, 300, 1);
    const before = new Set(s.culledTokens());
    s.view.getViewportInstance()!.moveCenter(2500, 2600);
    s.frames(1);
    const first = s.canvasPixels();
    const arrived = [...before].filter((id) => !s.culledTokens().includes(id));
    expect(arrived.length).toBeGreaterThan(3);
    const drawn = s.withoutCulling(() => {
      s.app.renderer.render(s.app.stage);
      return s.canvasPixels();
    });
    expect(differing(first, drawn)).toBe(0);
  });

  it('draws a token as it is dragged into view and leaves it out as it is dragged away, every frame as without a culler', async () => {
    const s = await open();
    const viewport = s.view.getViewportInstance()!;
    // Away from the scattered tokens: one under the pointer and one far to its left, selected together, so the far one is dragged along.
    const [y, x] = [-600, 60];
    look(s, 300, y, 0.5);
    const near: TokenEntity = { id: 'near', kind: 'token', imagePath: '', size: 1, x, y } as TokenEntity;
    const far: TokenEntity = { id: 'far', kind: 'token', imagePath: '', size: 1, x: x - 400, y, ringColor: '#ff00ff' } as TokenEntity;
    s.store.getState().addTokens([near, far]);
    await expect.poll(() => {
      s.frames(1);
      const sprites = s.view.getTokenRenderer()!.getTokenSprites();
      return Boolean(sprites.near && sprites.far);
    }).toBe(true);
    s.store.getState().setSelection(['near', 'far']);
    s.frames(2);
    const sprites = s.view.getTokenRenderer()!.getTokenSprites();
    expect(sprites.far!.renderable).toBe(false);
    const canvas = s.app.canvas;
    const send = (type: string, at: number): void => {
      const screen = viewport.toScreen(at, y);
      const rect = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: rect.left + screen.x, clientY: rect.top + screen.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    };
    send('pointerdown', x);
    s.frames(1);
    const seen: boolean[] = [];
    let farthest = -Infinity;
    // Across the pane to its right side, which brings the far token on screen, and back.
    const path = [...Array.from({ length: 12 }, (_, i) => x + (i + 1) * 40), ...Array.from({ length: 12 }, (_, i) => x + 480 - (i + 1) * 40)];
    for (const at of path) {
      send('pointermove', at);
      s.frames(1);
      seen.push(sprites.far!.renderable);
      farthest = Math.max(farthest, sprites.far!.position.x);
      expect(differing(s.pixels(), s.withoutCulling(() => s.pixels()))).toBe(0);
    }
    expect(sprites.far!.position.x).toBeCloseTo(x - 400, 0);
    // On screen at the far end: the camera shows 44 to 556.
    expect(farthest).toBeGreaterThan(100);
    send('pointerup', x);
    s.frames(2);
    // It came into the drawn area on the way and left it on the way back.
    expect(seen.slice(0, 12)).toContain(true);
    expect(seen.at(-1)).toBe(false);
  });

  it.each([1, 1.3])('shows the pins\' names at zoom %s as a view without a culler does where a chain of names that cover each other starts at a pin it leaves out', async (zoom) => {
    const s = await openCullingScene({ size: SIZE, tokens: 0, pins: 0, world: WORLD });
    scenes.push(s);
    const pins = (s.view as unknown as { pinRenderer: PinRenderer }).pinRenderer;
    const groups = (): Record<string, Container> => (pins as unknown as { pinSprites: Record<string, Container> }).pinSprites;
    // A map large enough to carry the names at full size, each name wider than the gap between two pins.
    pins.setMapSize(() => ({ width: 4000, height: 4000 }));
    const row: Record<string, NotePin> = {};
    // In the pins' order from far right of the view to its middle, so the first pin of the chain is left out.
    for (let i = 0; i < 16; i++) {
      const id = `row${i}`;
      row[id] = { id, kind: 'pin', x: 128 + 110 * (15 - i), y: 128, icon: 'pin', notePath: `notes/${id}.md`, name: `Watchtower of the Ninth Gate ${i}`, showName: true } as NotePin;
    }
    s.store.setState((state) => ({ objects: { ...state.objects, pins: row } }));
    await expect.poll(() => {
      s.frames(1);
      return Object.keys(row).every((id) => groups()[id]);
    }).toBe(true);
    look(s, 128, 128, zoom);
    expect(Object.keys(row).filter((id) => !groups()[id]!.renderable).length).toBeGreaterThan(4);
    const faces = (pins as unknown as { pinFaces: Map<string, { name: { view: Container } | null }> }).pinFaces;
    expect(Object.keys(row).filter((id) => groups()[id]!.renderable && faces.get(id)?.name?.view.visible).length).toBeGreaterThan(1);
    const culled = s.pixels();
    // No culler for the pins: releasing them to one that draws everywhere draws every pin and lays the names out again.
    const off = new ViewCuller(() => ({ camera: { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 }, players: null }));
    pins.marks.cullWith(off);
    s.frames(2);
    expect(Object.keys(row).every((id) => groups()[id]!.renderable)).toBe(true);
    expect(differing(culled, s.pixels())).toBe(0);
    off.destroy();
  });

  it('lights the view with a light carried by a token it leaves out', async () => {
    const s = await openCullingScene({ size: SIZE, tokens: 0, pins: 0, world: WORLD });
    scenes.push(s);
    s.store.setState((state) => ({ lighting: { ...state.lighting, enabled: true, ambient: 0 } }));
    const lantern = { id: 'lantern', kind: 'token', imagePath: '', size: 1, x: 640, y: 128, light: { bright: 60, dim: 100, color: '#ffffff', intensity: 1, animation: 'none' } } as TokenEntity;
    s.store.getState().addTokens([lantern]);
    await expect.poll(() => {
      s.frames(1);
      return Boolean(s.view.getTokenRenderer()!.getTokenSprites().lantern);
    }).toBe(true);
    look(s, 128, 128, 1);
    expect(s.culledTokens()).toEqual(['lantern']);
    // Near the pane's right edge, 400 px from the lantern: inside its bright light.
    const shade = (pixels: ArrayLike<number>): number => pixels[(128 * SIZE + 240) * 4]!;
    let lit = 0;
    await vi.waitFor(() => {
      s.frames(2);
      lit = shade(s.pixels());
      expect(lit).toBeGreaterThan(60);
    }, { timeout: 20_000, interval: 50 });
    expect(differing(s.pixels(), s.withoutCulling(() => s.pixels()))).toBe(0);
    s.store.getState().patchObject('tokens', 'lantern', { light: undefined });
    await vi.waitFor(() => {
      s.frames(2);
      // The GM still sees the dark floor, dimmed.
      expect(shade(s.pixels())).toBeLessThan(lit - 20);
    }, { timeout: 20_000, interval: 50 });
  });

  it('rebuilds no render group\'s instructions while the camera pans inside the drawn area, and some once it leaves it', async () => {
    const s = await open();
    look(s, 1500, 1500, 1);
    const inside = rebuilds(s, () => {
      for (let step = 1; step <= 20; step++) {
        s.view.getViewportInstance()!.moveCenter(1500 + step * 5, 1500 - step * 3);
        s.frames(1);
      }
    });
    expect(inside).toBe(0);
    const leaving = rebuilds(s, () => {
      s.view.getViewportInstance()!.moveCenter(1700, 1500);
      s.frames(1);
    });
    expect(leaving).toBeGreaterThan(0);
  });

  it('shows the players\' HUD of a token it leaves out where that HUD alone reaches into the players\' frame, as it is now', async () => {
    const s = await openCullingScene({ size: SIZE, tokens: 0, pins: 0, world: WORLD });
    scenes.push(s);
    const ui = (s.view.getTokenRenderer() as unknown as { uiManager: { resourceDefsProvider: () => ResourceDefinition[] } }).uiManager;
    // A wheel, on the token's right: players see it at rest, the GM only on a hovered or selected token, so the culler measures the token without it.
    const wheelFor = (audience: PlayerAudience) => (): ResourceDefinition[] => [withPlayerAudience({ ...HP_RESOURCE, slot: 2 }, audience)];
    ui.resourceDefsProvider = wheelFor('everyone');
    s.store.setState((state) => ({ tokenSettings: { ...state.tokenSettings, showNameplates: false } }));
    const frame: PlayerFrame = { ...ELSEWHERE, scale: 1 };
    const { x: left, y: top, height } = frameView(frame).rect;
    s.store.getState().addTokens([{ id: 'edge', kind: 'character', imagePath: '', size: 1, x: left - 30, y: top + height / 2, resources: { hp: { current: 4, max: 10 } } } as Character]);
    await expect.poll(() => {
      s.frames(1);
      return Boolean(s.view.getTokenRenderer()!.getTokenSprites().edge);
    }).toBe(true);
    look(s, 300, 300, 1);
    expect(s.culledTokens()).toEqual(['edge']);
    const wheelShown = playersPixels(s, frame);
    expect(differing(wheelShown, s.withoutCulling(() => playersPixels(s, frame)))).toBe(0);
    // The wheel is no longer for players: the frame shows it no more, though the token is still left out.
    ui.resourceDefsProvider = wheelFor('hidden');
    const wheelGone = playersPixels(s, frame);
    expect(differing(wheelShown, wheelGone)).toBeGreaterThan(200);
    expect(differing(wheelGone, s.withoutCulling(() => playersPixels(s, frame)))).toBe(0);
  });
});
