import { Container, RenderTexture, Ticker, type ContainerChild, type Renderer } from 'pixi.js';
import { expect } from 'vitest';
import { holdRenders } from '../../src/app/pixi/RenderScheduler';
import type { NotePin, TokenEntity } from '../../src/app/types';
import { random } from './hashCorpus';
import { openMapView, type MapView } from './mapView';

export interface CullingSceneOptions {
  /** The side of the pane, and of the map's floor. */
  size: number;
  tokens: number;
  pins: number;
  /** The world the tokens and pins are spread over, from the origin. */
  world: { width: number; height: number };
  seed?: number;
}

export interface CullingScene extends MapView {
  ids: string[];
  /** Display frames of the view: its ticker runs, and with it the culler and the renders it asks for. */
  frames(count?: number): void;
  /** The stage as the GM's camera shows it, rendered off screen. */
  pixels(): Uint8Array | Uint8ClampedArray;
  /** The canvas as the last render left it, read in the same task. */
  canvasPixels(): Uint8Array;
  /** Runs `draw` with nothing left out, as a view without a culler draws, and leaves out again what was. */
  withoutCulling<T>(draw: () => T): T;
  /** Every display object the culler leaves out now. */
  culled(): Container[];
  /** The tokens whose sprites are left out. */
  culledTokens(): string[];
  /** Ends the test's scene. */
  close(): void;
}

const NAMES = ['Aldric', 'Brannoc the Unbowed', 'Cyra', 'Dorn', 'Elowen of the Ninth Gate', 'Fenwick', 'Grisla', 'Hob'];
const RINGS = ['#e93147', '#3a7bd5', '#2fbf71', '#f5a623', '#9b59b6', '#ffffff'];

function walk(node: ContainerChild, visit: (node: Container) => void): void {
  visit(node);
  for (const child of node.children) walk(child, visit);
}

/** The number of bytes in which two pictures of one size differ by more than `tolerance`. */
export function differing(a: ArrayLike<number>, b: ArrayLike<number>, tolerance = 0): number {
  expect(a.length).toBe(b.length);
  let count = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > tolerance) count++;
  return count;
}

/**
 * A map view as Atlas builds it (`openMapView`), with named character tokens and named pins spread
 * over a world far larger than its pane, seeded so every run places them alike.
 */
export async function openCullingScene({ size, tokens, pins, world, seed = 7 }: CullingSceneOptions): Promise<CullingScene> {
  const map = await openMapView({ size, floor: 0x5a6a50, cell: 40 });
  const { view, app, store } = map;
  const rand = random(seed);
  const target = RenderTexture.create({ width: size, height: size });
  store.setState((state) => ({ tokenSettings: { ...state.tokenSettings, showNameplates: true } }));
  const ids = Array.from({ length: tokens }, (_, i) => `t${i}`);
  const placed: TokenEntity[] = ids.map((id, i) => ({
    id, kind: 'character', imagePath: '', size: 1 + (i % 3 === 0 ? 1 : 0), x: rand() * world.width, y: rand() * world.height,
    name: `${NAMES[i % NAMES.length]} ${i}`, ringColor: RINGS[i % RINGS.length],
  } as TokenEntity));
  const pinRecord: Record<string, NotePin> = {};
  for (let i = 0; i < pins; i++) {
    const id = `p${i}`;
    pinRecord[id] = { id, kind: 'pin', x: rand() * world.width, y: rand() * world.height, icon: 'pin', notePath: `notes/Place ${i}.md`, name: `Place ${i}`, showName: true } as NotePin;
  }
  // A held view takes every token's art in one go, as a scene's load does.
  holdRenders(app, true);
  store.setState((state) => ({ objects: { ...state.objects, pins: pinRecord } }));
  store.getState().addTokens(placed);
  let time = performance.now();
  const frames = (count = 1): void => {
    for (let i = 0; i < count; i++) {
      Ticker.shared.update(time += 16);
      app.ticker.update(time);
    }
  };
  await expect.poll(() => {
    frames(2);
    const sprites = view.getTokenRenderer()?.getTokenSprites() ?? {};
    return ids.every((id) => sprites[id] instanceof Container);
  }, { timeout: 120_000, interval: 50 }).toBe(true);
  holdRenders(app, false);
  frames(4);
  const gl = (app.renderer as Renderer & { gl: WebGL2RenderingContext }).gl;
  const culled = (): Container[] => {
    const found: Container[] = [];
    walk(app.stage, (node) => {
      if (!node.renderable) found.push(node);
    });
    return found;
  };
  return {
    ...map,
    ids,
    frames,
    pixels: () => {
      app.renderer.render({ container: app.stage, target, clear: true });
      return app.renderer.extract.pixels({ target }).pixels;
    },
    canvasPixels: () => {
      const { width, height } = gl.canvas;
      const out = new Uint8Array(width * height * 4);
      // The canvas's own framebuffer, whatever the renderer left bound: a back buffer is copied onto it after each render.
      const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);
      gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
      return out;
    },
    withoutCulling: <T,>(draw: () => T): T => {
      const left = culled();
      for (const node of left) node.renderable = true;
      try {
        return draw();
      } finally {
        for (const node of left) node.renderable = false;
      }
    },
    culled,
    culledTokens: () => Object.entries(view.getTokenRenderer()?.getTokenSprites() ?? {}).flatMap(([id, sprite]) => (sprite && !sprite.renderable ? [id] : [])),
    close: () => {
      target.destroy(true);
      map.destroy();
    },
  };
}
