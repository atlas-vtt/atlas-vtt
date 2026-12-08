import { describe, expect, it, vi } from 'vitest';
import { commands } from 'vitest/browser';
import type { Sprite } from 'pixi.js';
import type { FogEdge } from '../../src/app/fog/fogEdge';
import type { FogOperation, FogRectangleFill } from '../../src/app/types/fogTypes';
import { fogScenes } from '../helpers/fogCoverageScene';

/**
 * Plain fog draws for players exactly as it did before the fog had looks: the players' frame and
 * the peek, with a hard, a soft and a crackled edge and halfway through a fade, pixel for pixel
 * against pictures of the frames as Atlas drew them then (`tests/fixtures/fogPlain`, written by
 * this test with `VITE_FOG_REFERENCE=write` on the commit before fog looks).
 */
const SIZE = 128;
const REFERENCE = 'tests/fixtures/fogPlain';
const WRITE = (import.meta.env as Record<string, string | undefined>).VITE_FOG_REFERENCE === 'write';
const scenes = fogScenes({ fades: true });
type Scene = Awaited<ReturnType<typeof scenes.scene>>;

const rect = (id: string, timestamp: number, x: number, y: number, width: number, height: number, isErasing = false): FogRectangleFill =>
  ({ id, timestamp, kind: 'fog', type: 'rectangle', x, y, width, height, isErasing });
const COVER = rect('cover', 1, 8, 8, 112, 112);
const HOLE = rect('hole', 2, 40, 36, 44, 50, true);
const both = (...ops: FogOperation[]): Record<string, FogOperation> => Object.fromEntries(ops.map((op) => [op.id, op]));

async function scene(edge: FogEdge | null): Promise<Scene> {
  const s = await scenes.scene(both(COVER, HOLE));
  // A coloured map: every channel of the players' frame says what the fog left of it
  (s.viewport.children[0] as Sprite).tint = 0x3fa0d8;
  s.showMapImage({ x: 0, y: 0, width: SIZE, height: SIZE });
  if (edge) s.fog.setEdge(edge);
  return s;
}

async function png(pixels: Uint8ClampedArray): Promise<string> {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), SIZE, SIZE), 0, 0);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function pixelsOf(base64: string): Promise<Uint8ClampedArray> {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' }));
  const context = new OffscreenCanvas(SIZE, SIZE).getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, SIZE, SIZE).data;
}

/** Writes the frame as the reference, or says by how much it lies from the reference at most, in any channel. */
/** The references were recorded on one GPU; another rounds a blended edge a level or two differently, while a change in what the fog covers moves pixels by far more. */
const GPU_ROUNDING = 2;

async function apartFromReference(name: string, pixels: Uint8ClampedArray): Promise<number> {
  const path = `${REFERENCE}/${name}.png`;
  if (WRITE) {
    await commands.writeFile(path, await png(pixels), 'base64');
    return 0;
  }
  const reference = await pixelsOf(await commands.readFile(path, 'base64'));
  let most = 0;
  for (let i = 0; i < pixels.length; i++) most = Math.max(most, Math.abs(pixels[i]! - reference[i]!));
  return most;
}

const players = (s: Scene): Uint8ClampedArray => s.rgba(s.fog.getPlayerViewLayers());

describe('plain fog in the players\' picture', () => {
  it.each([
    ['hard', null],
    ['soft', { style: 'soft', width: 24 }],
    ['crackle', { style: 'crackle', width: 24 }],
  ] as const)('draws a %s edge as before, in the players\' frame and in the peek', async (name, edge) => {
    const s = await scene(edge);
    expect(await apartFromReference(`${name}-frame`, players(s))).toBeLessThanOrEqual(GPU_ROUNDING);
    s.peek(true);
    expect(await apartFromReference(`${name}-peek`, s.rgba())).toBeLessThanOrEqual(GPU_ROUNDING);
  });

  it('draws a fade halfway as before', async () => {
    const s = await scene({ style: 'crackle', width: 24 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    s.setFog(both(COVER, HOLE, rect('wider', 3, 70, 20, 30, 40, true)));
    expect(s.fog.fading).toBe(true);
    vi.advanceTimersByTime(40);
    expect(await apartFromReference('fade-frame', players(s))).toBeLessThanOrEqual(GPU_ROUNDING);
  });
});
