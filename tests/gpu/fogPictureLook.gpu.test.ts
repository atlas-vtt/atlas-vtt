import { describe, expect, it, vi } from 'vitest';
import type { Sprite } from 'pixi.js';
import type { FogEdge } from '../../src/app/fog/fogEdge';
import type { FogLook, FogPictureFit } from '../../src/app/fog/fogLook';
import type { FogOperation, FogRectangleFill } from '../../src/app/types/fogTypes';
import { fogScenes } from '../helpers/fogCoverageScene';

/**
 * A picture as the fog: players see it wherever the fog covers and the map wherever it is
 * cleared, the GM sees both at the GM's opacity, and it lies on the map at any pan and zoom. The
 * picture only colours the fog: it never shows players more of the map than plain fog would.
 */
const SIZE = 128;
const PATH = 'art/ritual.png';

/** Left half red, right half blue, its middle square transparent and a band below it half so: no green anywhere. */
function ritual(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, 16, 32);
  ctx.fillStyle = '#0000ff';
  ctx.fillRect(16, 0, 16, 32);
  ctx.clearRect(12, 12, 8, 8);
  ctx.globalAlpha = 0.5;
  ctx.clearRect(0, 24, 32, 4);
  ctx.fillStyle = '#ff00ff';
  ctx.fillRect(0, 24, 32, 4);
  return canvas;
}

/** Squares of 8 picture pixels, red and blue in turn. */
function checker(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d')!;
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#ff0000' : '#0000ff';
      ctx.fillRect(x * 8, y * 8, 8, 8);
    }
  }
  return canvas;
}

let art: () => HTMLCanvasElement = ritual;
const pictures = { exists: (path: string): boolean => path === PATH, load: (path: string): Promise<HTMLCanvasElement | null> => Promise.resolve(path === PATH ? art() : null) };
// Fades stay on for every test of the file: the hooks of one set of scenes reach every test in it
const scenes = fogScenes({ fades: true, pictures });
type Scene = Awaited<ReturnType<typeof scenes.scene>>;

const rect = (id: string, timestamp: number, x: number, y: number, width: number, height: number, isErasing = false): FogRectangleFill =>
  ({ id, timestamp, kind: 'fog', type: 'rectangle', x, y, width, height, isErasing });
const COVER = rect('cover', 1, 8, 8, 112, 112);
const HOLE = rect('hole', 2, 40, 36, 44, 50, true);
const both = (...ops: FogOperation[]): Record<string, FogOperation> => Object.fromEntries(ops.map((op) => [op.id, op]));
const look = (fit: FogPictureFit, path = PATH): FogLook => ({ kind: 'picture', path, fit });

/** Lets a picture read for the fog arrive: it is read in tasks of its own. */
async function arrived(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

async function scene(ops: Record<string, FogOperation>, edge: FogEdge | null, fogLook: FogLook | null): Promise<Scene> {
  const s = await scenes.scene(ops);
  (s.viewport.children[0] as Sprite).tint = 0x00ff00;
  s.showMapImage({ x: 0, y: 0, width: SIZE, height: SIZE });
  if (edge) s.fog.setEdge(edge);
  if (fogLook) s.store.getState().setFogLook(fogLook);
  await arrived();
  return s;
}

const at = (pixels: Uint8ClampedArray, x: number, y: number): number[] => Array.from(pixels.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3));
const players = (s: Scene): Uint8ClampedArray => s.rgba(s.fog.getPlayerViewLayers());

/** Pixels where the picture's frame shows more of the green map than plain fog's: none may. */
function moreMap(withPicture: Uint8ClampedArray, plain: Uint8ClampedArray): number {
  let count = 0;
  for (let i = 1; i < plain.length; i += 4) if (withPicture[i]! > plain[i]!) count++;
  return count;
}

describe('a picture as the fog', () => {
  it('shows the picture where the fog covers and the map where it is cleared; the GM sees both', async () => {
    const s = await scene(both(COVER, HOLE), null, look({ mode: 'stretch' }));
    const frame = players(s);
    expect(at(frame, 20, 60)).toEqual([255, 0, 0]);
    expect(at(frame, 110, 20)).toEqual([0, 0, 255]);
    expect(at(frame, 60, 60)).toEqual([0, 255, 0]);
    // Outside the fog altogether, the map
    expect(at(frame, 2, 2)).toEqual([0, 255, 0]);
    const gm = s.rgba();
    const [r, g, b] = at(gm, 20, 60);
    expect(r).toBeGreaterThan(100);
    expect(g).toBeGreaterThan(100);
    expect(b).toBeLessThan(10);
    expect(at(gm, 60, 60)).toEqual([0, 255, 0]);
  });

  it('is dark where the picture is transparent, as plain fog', async () => {
    const s = await scene(both(COVER), null, look({ mode: 'stretch' }));
    // The picture's transparent middle lies at map (48..80, 48..80)
    expect(at(players(s), 64, 64)).toEqual([0, 0, 0]);
  });

  it('lies on the map as the camera moves and zooms', async () => {
    art = checker;
    try {
      const s = await scene(both(rect('all', 1, 0, 0, SIZE, SIZE)), null, look({ mode: 'tile', scale: 1 }));
      // Each square is 8 map pixels: its middle is red or blue by the square's place on the map
      const colourAt = (pixels: Uint8ClampedArray, x: number, y: number): 'red' | 'blue' | 'other' => {
        const [r, , b] = at(pixels, x, y);
        return r! > 200 && b! < 50 ? 'red' : b! > 200 && r! < 50 ? 'blue' : 'other';
      };
      const onMap = (wx: number, wy: number): 'red' | 'blue' => ((Math.floor(wx / 8) + Math.floor(wy / 8)) % 2 === 0 ? 'red' : 'blue');
      const middles = Array.from({ length: 6 }, (_, i) => 12 + 16 * i);
      for (const view of [{ x: 0, y: 0, zoom: 1 }, { x: 5, y: 3, zoom: 1 }, { x: 13, y: 21, zoom: 2 }, { x: 2, y: 30, zoom: 0.5 }]) {
        s.viewport.scale.set(view.zoom);
        s.viewport.position.set(-view.x * view.zoom, -view.y * view.zoom);
        const frame = players(s);
        for (const sx of middles) {
          for (const sy of middles) {
            const wx = sx / view.zoom + view.x;
            const wy = sy / view.zoom + view.y;
            // Far enough from a square's border that filtering cannot mix the two colours
            const inner = (v: number): boolean => Math.abs((v % 8) - 4) <= 2 / Math.max(view.zoom, 0.5);
            if (wx >= SIZE || wy >= SIZE || !inner(wx) || !inner(wy)) continue;
            expect(colourAt(frame, sx, sy), `screen (${sx}, ${sy}) at ${JSON.stringify(view)}`).toBe(onMap(wx, wy));
          }
        }
      }
    } finally {
      art = ritual;
    }
  });

  it.each([
    ['a hard edge', null],
    ['a soft edge', { style: 'soft', width: 24 }],
    ['a crackled edge', { style: 'crackle', width: 24 }],
  ] as const)('never shows players more of the map than plain fog, with %s', async (_name, edge) => {
    for (const fit of [{ mode: 'stretch' }, { mode: 'tile', scale: 0.75 }] as const) {
      const plain = await scene(both(COVER, HOLE), edge, null);
      const pictured = await scene(both(COVER, HOLE), edge, look(fit));
      expect(moreMap(players(pictured), players(plain))).toBe(0);
      plain.peek(true);
      pictured.peek(true);
      expect(moreMap(pictured.rgba(), plain.rgba())).toBe(0);
    }
  });

  it('never shows players more of the map than plain fog while the fog fades', async () => {
    const plain = await scene(both(COVER, HOLE), { style: 'crackle', width: 24 }, null);
    const pictured = await scene(both(COVER, HOLE), { style: 'crackle', width: 24 }, look({ mode: 'stretch' }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    for (const next of [both(COVER, HOLE, rect('wider', 3, 70, 20, 30, 40, true)), both(COVER)]) {
      plain.setFog(next);
      pictured.setFog(next);
      expect(pictured.fog.fading).toBe(true);
      for (const step of [0, 30, 60, 90]) {
        vi.advanceTimersByTime(step);
        expect(moreMap(players(pictured), players(plain)), `${step} ms into the fade`).toBe(0);
      }
      vi.advanceTimersByTime(1000);
    }
  });

  it('is plain fog where the picture is not in the vault', async () => {
    const s = await scene(both(COVER, HOLE), null, look({ mode: 'stretch' }, 'art/gone.png'));
    expect(at(players(s), 20, 60)).toEqual([0, 0, 0]);
  });
});
