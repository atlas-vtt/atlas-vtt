import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FOG_EDGE, HARD_FOG_EDGE, type FogEdge } from '../../src/app/fog/fogEdge';
import type { FogLook } from '../../src/app/fog/fogLook';
import { DESKTOP_BUDGETS } from '../../src/app/platform/deviceBudgets';
import type { FogBrushStroke, FogLassoFill, FogOperation, FogRectangleFill } from '../../src/app/types/fogTypes';
import { fogPictureBench, type BenchCamera, type FogPictureBench, type FogPictureBenchOptions } from '../helpers/fogPictureBench';

/**
 * The fog's canvas within the device's budget. A map within it is drawn exactly as without one. A
 * map beyond it gets a coarser canvas, on which the fog grows by what the coarser pixels blur: no
 * pixel of the map shows more than without the budget, in the players' picture or the GM's.
 */
const UNBOUNDED = { fogCanvasSide: Infinity, fogCanvasPixels: Infinity };
const EDGES: ReadonlyArray<readonly [string, FogEdge]> = [
  ['a hard edge', HARD_FOG_EDGE],
  ['a crackled edge', DEFAULT_FOG_EDGE],
  ['a soft edge', { style: 'soft', width: 15 }],
  ['a wide soft edge', { style: 'soft', width: 60 }],
];

const rect = (id: string, timestamp: number, x: number, y: number, width: number, height: number, isErasing = false): FogRectangleFill =>
  ({ id, timestamp, kind: 'fog', type: 'rectangle', x, y, width, height, isErasing });

/** A map hidden whole, then a room, a round clearing, a slanted cut and a small dab revealed, and an island in the room hidden again: outlines of every slant. */
function rooms(x: number, y: number, size: number): Record<string, FogOperation> {
  const room = rect('room', 2, x, y, size * 0.4, size * 0.3, true);
  const clearing: FogBrushStroke = { id: 'clearing', kind: 'fog', type: 'brush', timestamp: 3, isErasing: true, brushRadius: size * 0.08, points: [{ x: x + size * 0.6, y: y + size * 0.2 }] };
  const dab: FogBrushStroke = { id: 'dab', kind: 'fog', type: 'brush', timestamp: 4, isErasing: true, brushRadius: 3, points: [{ x: x + size * 0.8, y: y + size * 0.6 }] };
  const cut: FogLassoFill = { id: 'cut', kind: 'fog', type: 'lasso', timestamp: 5, isErasing: true, points: [{ x: x + size * 0.1, y: y + size * 0.5 }, { x: x + size * 0.6, y: y + size * 0.45 }, { x: x + size * 0.25, y: y + size * 0.9 }] };
  const island = rect('island', 6, x + size * 0.1, y + size * 0.1, size * 0.1, size * 0.07);
  return { room, clearing, dab, cut, island };
}

const benches: FogPictureBench[] = [];
afterEach(() => {
  while (benches.length) benches.pop()!.destroy();
  vi.useRealTimers();
});

async function bench(options: FogPictureBenchOptions): Promise<FogPictureBench> {
  const made = await fogPictureBench(options);
  benches.push(made);
  return made;
}

/** The pixels where `capped` shows more of the white map than `unbounded`, in any colour channel. */
function clearer(capped: Uint8ClampedArray, unbounded: Uint8ClampedArray): number {
  let count = 0;
  for (let i = 0; i < capped.length; i += 4) {
    if (capped[i]! > unbounded[i]! || capped[i + 1]! > unbounded[i + 1]! || capped[i + 2]! > unbounded[i + 2]!) count++;
  }
  return count;
}

function differing(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let count = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) count++;
  return count;
}

describe('a map beyond the fog canvas\' budget', () => {
  const MAP = { width: 256, height: 256 };
  const fog = { cover: rect('cover', 1, 0, 0, 256, 256), ...rooms(20, 20, 216) };
  /** The whole map, a room's corner and the dab close up, and an edge seen between two pixels of the fine canvas. */
  const cameras: BenchCamera[] = [{ x: -20, y: -20, side: 296 }, { x: 10, y: 10, side: 64 }, { x: 180, y: 140, side: 32 }, { x: 101.25, y: 79.5, side: 16 }];

  describe.each([
    ['far beyond, as a 20,000 px map is on a desktop', 135 * 135],
    ['just beyond', 320 * 320],
  ] as const)('%s', (_name, fogCanvasPixels) => {
    it.each(EDGES)('shows no pixel of the map more than without the budget, with %s, to players and to the GM', async (_edge, edge) => {
      for (const gm of [false, true]) {
        const unbounded = await bench({ map: MAP, fog, edge, gm, canvasBudget: UNBOUNDED });
        const capped = await bench({ map: MAP, fog, edge, gm, canvasBudget: { fogCanvasSide: Infinity, fogCanvasPixels } });
        for (const camera of cameras) expect(clearer(capped.pixels(camera), unbounded.pixels(camera))).toBe(0);
      }
    });
  });

  it.each(EDGES)('shows no pixel of the map more than without the budget while a stroke is under way, with %s', async (_edge, edge) => {
    const brush = (id: string, isErasing: boolean, x: number, y: number): FogBrushStroke =>
      ({ id, kind: 'fog', type: 'brush', timestamp: 9, isErasing, brushRadius: 9, points: [{ x, y }, { x: x + 30, y: y + 12 }] });
    const lasso = (id: string, x: number, y: number): FogLassoFill =>
      ({ id, kind: 'fog', type: 'lasso', timestamp: 9, isErasing: false, points: [{ x, y }, { x: x + 40, y: y + 5 }, { x: x + 12, y: y + 30 }] });
    const strokes: Array<FogOperation | FogOperation[]> = [
      brush('wipe', true, 60, 150),
      brush('paint', false, 40, 40),
      lasso('lasso', 30, 30),
      rect('box', 9, 33.3, 41.7, 20.5, 17.2),
      [rect('cell', 9, 30, 30, 16, 16), lasso('cell2', 46, 30)],
      [rect('reveal', 9, 120, 120, 30, 30, true), brush('wipe2', true, 100, 180)],
    ];
    const unbounded = await bench({ map: MAP, fog, edge, canvasBudget: UNBOUNDED });
    const capped = await bench({ map: MAP, fog, edge, canvasBudget: { fogCanvasSide: Infinity, fogCanvasPixels: 135 * 135 } });
    for (const stroke of strokes) {
      unbounded.picture.drawStroke(stroke);
      capped.picture.drawStroke(stroke);
      for (const camera of cameras) expect(clearer(capped.pixels(camera), unbounded.pixels(camera))).toBe(0);
    }
  });

  it('covers a dab smaller than what the coarse canvas blurs, which the fine one shows', async () => {
    const unbounded = await bench({ map: MAP, fog, edge: HARD_FOG_EDGE, canvasBudget: UNBOUNDED });
    const capped = await bench({ map: MAP, fog, edge: HARD_FOG_EDGE, canvasBudget: { fogCanvasSide: Infinity, fogCanvasPixels: 80 * 80 } });
    // The dab's middle: open ground on the fine canvas, fog on the coarse one
    const dab = { x: 20 + 216 * 0.8 - 1, y: 20 + 216 * 0.6 - 1, side: 2 };
    expect(unbounded.pixels(dab)[0]).toBeGreaterThan(200);
    expect(capped.pixels(dab)[0]).toBeLessThan(10);
  });
});

describe('a map within the fog canvas\' budget, 8,000 px a side', () => {
  const MAP = { width: 8000, height: 8000 };
  const fog = { cover: rect('cover', 1, 0, 0, 8000, 8000), ...rooms(3700, 3700, 600) };
  const cameras: BenchCamera[] = [{ x: -200, y: -200, side: 8400 }, { x: 3690, y: 3690, side: 128 }, { x: 4150, y: 4050, side: 32 }, { x: 7900, y: 7900, side: 200 }];
  const picture: FogLook = { kind: 'picture', path: 'art/ritual.png', fit: { mode: 'tile', scale: 1 } };
  const pictures = { exists: (path: string): boolean => path === picture.path, load: (): Promise<HTMLCanvasElement> => Promise.resolve(checker()) };

  it.each(EDGES)('is drawn exactly as without a budget, with %s, plain and with a picture as the fog, to players and to the GM, at rest and while an edit fades', async (_edge, edge) => {
    expect(DESKTOP_BUDGETS.fogCanvasPixels).toBeGreaterThanOrEqual(8400 * 8400 * 0.25);
    for (const gm of [false, true]) {
      for (const look of [null, picture]) {
        const unbounded = await bench({ map: MAP, fog, edge, gm, pictures, canvasBudget: UNBOUNDED });
        const budgeted = await bench({ map: MAP, fog, edge, gm, pictures, canvasBudget: DESKTOP_BUDGETS });
        if (look) {
          unbounded.store.getState().setFogLook(look);
          budgeted.store.getState().setFogLook(look);
          for (let i = 0; i < 6; i++) await Promise.resolve();
        }
        for (const camera of cameras) expect(differing(budgeted.pixels(camera), unbounded.pixels(camera))).toBe(0);
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
        const { island: _island, ...opened } = fog;
        unbounded.edit(opened);
        budgeted.edit(opened);
        expect(budgeted.picture.fading).toBe(true);
        vi.advanceTimersByTime(40);
        for (const camera of cameras) expect(differing(budgeted.pixels(camera), unbounded.pixels(camera))).toBe(0);
        vi.useRealTimers();
        while (benches.length) benches.pop()!.destroy();
      }
    }
  });
});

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
