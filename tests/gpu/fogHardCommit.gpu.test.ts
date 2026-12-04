import { afterEach, describe, expect, it, vi } from 'vitest';
import { HARD_FOG_EDGE } from '../../src/app/fog/fogEdge';
import { deviceProfile } from '../../src/app/platform/deviceProfile';
import type { FogBrushStroke, FogOperation, FogRectangleFill } from '../../src/app/types/fogTypes';
import { canvasAlpha, wholeFogCanvas } from '../helpers/fogCanvasReadback';
import { fogPictureBench, type FogPictureBench } from '../helpers/fogPictureBench';
import { meterTextures } from '../helpers/fogMemoryMeter';

/**
 * A hard-edged fog is drawn in parts while a stroke is under way, and wholly when the stroke is
 * committed: Chromium antialiases an outline with what else is drawn and where its canvas ends, so
 * only a whole redraw holds a whole redraw's pixels. What a step and a commit cost on a small, a large
 * and a huge map.
 */
const rect = (id: string, timestamp: number, x: number, y: number, width: number, height: number, isErasing = false): FogRectangleFill =>
  ({ id, timestamp, kind: 'fog', type: 'rectangle', x, y, width, height, isErasing });

const benches: FogPictureBench[] = [];
afterEach(() => {
  while (benches.length) benches.pop()!.destroy();
  vi.restoreAllMocks();
});

interface Costs {
  /** Main-thread milliseconds of a stroke's step, on average, and of the edit that commits it; and the commit until the GPU has done it. */
  readonly ms: { readonly step: number; readonly commit: number; readonly committed: number };
  /** Bytes the steps uploaded, and the commit. */
  readonly uploaded: { readonly steps: number; readonly commit: number };
  readonly texels: number;
  /** Pixels of the canvas after the commit whose alpha differs from a whole redraw's. */
  readonly apart: number;
}

async function commitCosts(width: number, height: number): Promise<Costs> {
  const cx = Math.round(width / 2);
  const cy = Math.round(height / 2);
  const cover = rect('cover', 1, 0, 0, width, height);
  const room = rect('room', 2, cx - 300, cy - 300, 600, 600, true);
  const b = await fogPictureBench({ map: { width, height }, fog: { cover, room }, edge: HARD_FOG_EDGE });
  benches.push(b);
  const camera = { x: cx - 400, y: cy - 400, side: 800 };
  b.pixels(camera);
  const gl = b.renderer.gl;
  const textures = meterTextures(gl);
  const points = [0, 1, 2, 3, 4, 5].map((step) => ({ x: cx - 120 + step * 40, y: cy + 250 }));
  const brush = (count: number): FogBrushStroke => ({ id: 'brush', timestamp: 3, kind: 'fog', type: 'brush', isErasing: true, brushRadius: 30, points: points.slice(0, count) });
  let stepping = 0;
  for (let count = 1; count <= points.length; count++) {
    const start = performance.now();
    b.picture.drawStroke(brush(count));
    stepping += performance.now() - start;
    b.pixels(camera);
  }
  const steps = textures.uploaded();
  const fog: Record<string, FogOperation> = { cover, room, brush: brush(points.length) };
  b.store.setState((state) => ({ objects: { ...state.objects, fog } }));
  const committing = performance.now();
  b.picture.drawCommitted(true);
  const commit = performance.now() - committing;
  gl.finish();
  const committed = performance.now() - committing;
  const uploaded = { steps, commit: textures.uploaded() - steps };
  textures.stop();
  b.picture.endFade();
  const whole = wholeFogCanvas({ width, height }, HARD_FOG_EDGE, deviceProfile().budgets);
  const wanted = whole.draw(fog);
  whole.destroy();
  const drawn = canvasAlpha(b.picture.sprite.texture.source.resource as HTMLCanvasElement);
  let apart = drawn.length === wanted.length ? 0 : Infinity;
  for (let i = 0; i < drawn.length && apart !== Infinity; i++) if (drawn[i] !== wanted[i]) apart++;
  const { pixelWidth, pixelHeight } = b.picture.sprite.texture.source;
  return { ms: { step: stepping / points.length, commit, committed }, uploaded, texels: pixelWidth * pixelHeight, apart };
}

describe.each([
  { width: 2000, height: 2000 },
  { width: 7000, height: 11000 },
  { width: 20000, height: 20000 },
])('a hard-edged stroke on a $width x $height map', ({ width, height }) => {
  it('is drawn in parts while under way, and the commit leaves the canvas as a whole redraw has it', async () => {
    const costs = await commitCosts(width, height);
    console.info(`[fogHardCommit] ${width} x ${height}: a step takes ${costs.ms.step.toFixed(1)} ms and uploads ${(costs.uploaded.steps / 6 / 1e3).toFixed(1)} kB; the commit takes ${costs.ms.commit.toFixed(1)} ms on the main thread, ${costs.ms.committed.toFixed(1)} ms until the GPU has done it, and uploads ${(costs.uploaded.commit / 1e6).toFixed(1)} MB`);
    expect(costs.apart).toBe(0);
    // Each step uploads the box of the stroke and its rim, at most 200 by 120 canvas pixels
    expect(costs.uploaded.steps).toBeGreaterThan(0);
    expect(costs.uploaded.steps).toBeLessThanOrEqual(6 * 200 * 120 * 4);
    expect(costs.uploaded.commit).toBe(costs.texels * 4);
  });
});
