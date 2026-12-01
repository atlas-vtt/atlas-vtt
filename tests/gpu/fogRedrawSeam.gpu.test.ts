import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_FOG_EDGE, type FogEdge } from '../../src/app/fog/fogEdge';
import { fogCanvasBounds } from '../../src/app/pixi/fog/fogBounds';
import { changedCanvasRect, changedFogBox, type CanvasRect } from '../../src/app/pixi/fog/fogChangedRect';
import type { FogBrushStroke, FogLassoFill, FogOperation, FogRectangleFill } from '../../src/app/types/fogTypes';
import { canvasAlpha } from '../helpers/fogCanvasReadback';
import { BENCH_SIZE, fogPictureBench, type BenchCamera, type FogPictureBench } from '../helpers/fogPictureBench';

/**
 * Where an edit's redrawn part of the fog's canvas meets the pixels it left alone, the fog runs on
 * without a step: across that border, through the edge of a room revealed before, the canvas differs
 * from a redraw of the whole fog by a few levels at most. A crackled edge cuts its cracks at a level
 * of that canvas, so a crack's outline there moves by a part of a map pixel.
 */
const MAP = { width: 1600, height: 1200 };
const rect = (id: string, timestamp: number, x: number, y: number, width: number, height: number, isErasing: boolean): FogRectangleFill =>
  ({ id, kind: 'fog', type: 'rectangle', timestamp, isErasing, x, y, width, height });
const cover = rect('cover', 0, 0, 0, MAP.width, MAP.height, false);
/** A room revealed before, its top edge slanting from (300, 300) to (1000, 350): the border of the part drawn anew crosses it. */
const room: FogLassoFill = { id: 'room', kind: 'fog', type: 'lasso', timestamp: 1, isErasing: true, points: [{ x: 300, y: 300 }, { x: 1000, y: 350 }, { x: 950, y: 800 }, { x: 320, y: 760 }] };
const roomTop = (x: number): number => 300 + (x - 300) * 50 / 700;
const brush = (points: FogBrushStroke['points'], brushRadius: number): FogBrushStroke => ({ id: 'next', kind: 'fog', type: 'brush', timestamp: 2, isErasing: true, brushRadius, points });

const benches: FogPictureBench[] = [];
afterEach(() => {
  while (benches.length) benches.pop()!.destroy();
});

interface Seam {
  /** The largest difference of a pixel's alpha from a whole redraw's within three pixels of the border, either side. */
  readonly canvas: number;
  /** The largest difference of the step between two pixels across the border from a whole redraw's step there. */
  readonly step: number;
  /** The largest difference of the picture where the border crosses the room's edge from the whole redraw's, at 1, 4 and 16 screen pixels a map pixel. */
  readonly picture: readonly number[];
  /** The same of a whole redraw with a shape more far away, against the whole redraw: what Chromium's rounding alone does there. */
  readonly flicker: readonly number[];
}

/** Where on the canvas an edit from `before` to `after` is drawn anew, as the picture of this map places it. */
function redrawn(before: Record<string, FogOperation>, after: Record<string, FogOperation>, edge: FogEdge, canvas: HTMLCanvasElement): CanvasRect {
  const map = { x: 0, y: 0, ...MAP };
  const frame = { bounds: fogCanvasBounds(map, undefined), scale: 0.5, width: canvas.width, height: canvas.height, reach: edge.width, map };
  return changedCanvasRect(changedFogBox(before, after)!, frame)!;
}

async function seam(edge: FogEdge, next: FogOperation): Promise<Seam> {
  const before = { cover, room };
  const after = { cover, room, [next.id]: next };
  const local = await fogPictureBench({ map: MAP, fog: before, edge });
  const whole = await fogPictureBench({ map: MAP, fog: after, edge });
  const far = brush([{ x: 1450, y: 1050 }, { x: 1500, y: 1100 }], 20);
  const elsewhere = await fogPictureBench({ map: MAP, fog: { ...after, far: { ...far, id: 'far', timestamp: 3 } }, edge });
  benches.push(local, whole, elsewhere);
  local.edit(after);
  local.picture.endFade();
  const canvas = local.picture.sprite.texture.source.resource as HTMLCanvasElement;
  const part = redrawn(before, after, edge, canvas);
  const drawn = canvasAlpha(canvas);
  const wanted = canvasAlpha(whole.picture.sprite.texture.source.resource as HTMLCanvasElement);
  const at = (x: number, y: number): number => y * canvas.width + x;
  let most = 0, step = 0;
  const across = (inside: number, outside: number, beside: number): void => {
    step = Math.max(step, Math.abs((drawn[inside]! - drawn[outside]!) - (wanted[inside]! - wanted[outside]!)));
    for (let d = -3; d <= 3; d++) most = Math.max(most, Math.abs((drawn[inside + d * beside] ?? 0) - (wanted[inside + d * beside] ?? 0)));
  };
  const right = part.x + part.width;
  const bottom = part.y + part.height;
  for (let y = part.y; y < bottom; y++) {
    if (part.x > 0) across(at(part.x, y), at(part.x - 1, y), 1);
    if (right < canvas.width) across(at(right - 1, y), at(right, y), 1);
  }
  for (let x = part.x; x < right; x++) {
    if (part.y > 0) across(at(x, part.y), at(x, part.y - 1), canvas.width);
    if (bottom < canvas.height) across(at(x, bottom - 1), at(x, bottom), canvas.width);
  }
  // Where the part's left border crosses the room's top edge
  const borderX = part.x / 0.5 - 200;
  const apart = (a: FogPictureBench, b: FogPictureBench, side: number): number => {
    const camera: BenchCamera = { x: borderX - side / 2, y: roomTop(borderX) - side / 2, side };
    const shown = a.pixels(camera);
    const meant = b.pixels(camera);
    let largest = 0;
    for (let i = 0; i < BENCH_SIZE * BENCH_SIZE * 4; i += 4) largest = Math.max(largest, Math.abs(shown[i]! - meant[i]!));
    return largest;
  };
  const sides = [BENCH_SIZE, 32, 8];
  return { canvas: most, step, picture: sides.map((side) => apart(local, whole, side)), flicker: sides.map((side) => apart(elsewhere, whole, side)) };
}

describe('the border of a part of the fog\'s canvas drawn anew', () => {
  it.each([
    ['the widest soft edge', { style: 'soft', width: 300 } satisfies FogEdge, brush([{ x: 1130, y: 470 }, { x: 1190, y: 540 }], 30)],
    ['the crackled edge', DEFAULT_FOG_EDGE, brush([{ x: 720, y: 300 }, { x: 880, y: 312 }], 12)],
  ] as const)('shows no step, %s', async (name, edge, next) => {
    const found = await seam(edge, next);
    console.info(`[fogRedrawSeam] ${name}: ${JSON.stringify(found)}`);
    expect(found.canvas).toBeLessThanOrEqual(3);
    expect(found.step).toBeLessThanOrEqual(3);
    // At a screen pixel a map pixel: no more than a tenth of a pixel's cover
    expect(found.picture[0]).toBeLessThanOrEqual(32);
  });
});
