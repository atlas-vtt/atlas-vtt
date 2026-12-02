import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_FOG_EDGE, HARD_FOG_EDGE, type FogEdge } from '../../src/app/fog/fogEdge';
import type { FogBrushStroke, FogLassoFill, FogOperation, FogRectangleFill } from '../../src/app/types/fogTypes';
import { fogPictureBench, type BenchCamera, type FogPictureBench } from '../helpers/fogPictureBench';
import { seededRandom } from '../helpers/randomFog';

/**
 * The fog of a map beyond the canvas' budget, drawn coarser, shows no pixel of the map more than the
 * same fog without the budget: random fog on maps of several shapes, every edge, at rest and with a
 * stroke under way, through cameras from the whole map to a few map pixels, to players and to the GM.
 */
type Fog = Record<string, FogOperation>;
type Area = { readonly width: number; readonly height: number };
const benches: FogPictureBench[] = [];
afterEach(() => {
  while (benches.length) benches.pop()!.destroy();
});

const UNBOUNDED = { fogCanvasSide: Infinity, fogCanvasPixels: Infinity };
const EDGES: ReadonlyArray<readonly [string, FogEdge]> = [
  ['hard', HARD_FOG_EDGE], ['crackled 15', DEFAULT_FOG_EDGE], ['soft 15', { style: 'soft', width: 15 }],
  ['soft 60', { style: 'soft', width: 60 }], ['crackled 60', { style: 'crackle', width: 60 }], ['soft 300', { style: 'soft', width: 300 }],
];
const MAPS: readonly Area[] = [{ width: 256, height: 256 }, { width: 301, height: 217 }, { width: 517, height: 283 }, { width: 233, height: 611 }];
/** The coarse canvas' pixels for one of the fine canvas'. */
const RATIOS = [0.9, 0.6, 0.41, 0.25];

function randomShape(random: () => number, map: Area, id: string, timestamp: number, isErasing: boolean): FogOperation {
  const px = (): number => -20 + random() * (map.width + 40);
  const py = (): number => -20 + random() * (map.height + 40);
  const kind = random();
  if (kind < 0.35) {
    const points = [{ x: px(), y: py() }];
    const n = 1 + Math.floor(random() * 4);
    for (let i = 1; i < n; i++) points.push({ x: points[i - 1]!.x + (random() - 0.5) * 100, y: points[i - 1]!.y + (random() - 0.5) * 100 });
    const op: FogBrushStroke = { id, kind: 'fog', type: 'brush', timestamp, isErasing, brushRadius: 1 + random() * random() * 30, points };
    return op;
  }
  if (kind < 0.65) {
    const x = px();
    const y = py();
    const op: FogLassoFill = { id, kind: 'fog', type: 'lasso', timestamp, isErasing, points: [{ x, y }, { x: x + (random() - 0.3) * 120, y: y + (random() - 0.5) * 50 }, { x: x + (random() - 0.5) * 50, y: y + (random() - 0.3) * 120 }] };
    return op;
  }
  const op: FogRectangleFill = { id, kind: 'fog', type: 'rectangle', timestamp, isErasing, x: px(), y: py(), width: 1 + random() * random() * 150, height: 1 + random() * random() * 150 };
  return op;
}

function randomFog(random: () => number, map: Area): Fog {
  const fog: Fog = { cover: { id: 'cover', kind: 'fog', type: 'rectangle', timestamp: 0, isErasing: false, x: 0, y: 0, width: map.width, height: map.height } };
  const n = 3 + Math.floor(random() * 6);
  for (let i = 1; i <= n; i++) fog[`op${i}`] = randomShape(random, map, `op${i}`, i, random() < 0.75);
  return fog;
}

/** Pixels of the white map clearer with the budget than without, in the camera's picture. */
function clearer(capped: Uint8ClampedArray, unbounded: Uint8ClampedArray): number {
  let count = 0;
  for (let i = 0; i < capped.length; i += 4) {
    if (Math.max(capped[i]! - unbounded[i]!, capped[i + 1]! - unbounded[i + 1]!, capped[i + 2]! - unbounded[i + 2]!) > 0) count++;
  }
  return count;
}

function cameras(random: () => number, map: Area): BenchCamera[] {
  const list: BenchCamera[] = [{ x: -20, y: -20, side: Math.max(map.width, map.height) + 40 }];
  for (let i = 0; i < 14; i++) {
    const side = [12, 24, 48, 96, 160][Math.floor(random() * 5)]!;
    list.push({ x: -10 + random() * (map.width + 20 - side), y: -10 + random() * (map.height + 20 - side), side });
  }
  return list;
}

function setFog(b: FogPictureBench, fog: Fog): void {
  b.store.setState((state) => ({ objects: { ...state.objects, fog } }));
  b.picture.drawCommitted();
}

describe.each([['players', false], ['the GM', true]] as const)('fog beyond the budget against fog without one, to %s', (_who, gm) => {
  it.each(['pixels', 'side'] as const)('shows no pixel of the map more, the budget on the canvas\' %s', async (kind) => {
    const found: string[] = [];
    for (const [m, map] of MAPS.entries()) {
      for (const ratio of RATIOS) {
        const bounds = { width: map.width + 400, height: map.height + 400 };
        const budget = kind === 'pixels'
          ? { fogCanvasSide: Infinity, fogCanvasPixels: Math.floor(bounds.width * bounds.height * 0.25 * ratio * ratio) }
          : { fogCanvasSide: Math.floor(Math.max(bounds.width, bounds.height) * 0.5 * ratio), fogCanvasPixels: Infinity };
        const random = seededRandom(1000 * m + Math.round(ratio * 100) + (gm ? 7 : 0));
        const first = randomFog(random, map);
        const unbounded = await fogPictureBench({ map, fog: first, edge: HARD_FOG_EDGE, gm, canvasBudget: UNBOUNDED });
        const capped = await fogPictureBench({ map, fog: first, edge: HARD_FOG_EDGE, gm, canvasBudget: budget });
        benches.push(unbounded, capped);
        for (const [edgeName, edge] of EDGES) {
          unbounded.picture.setEdge(edge);
          capped.picture.setEdge(edge);
          for (let f = 0; f < 3; f++) {
            const fog = randomFog(random, map);
            setFog(unbounded, fog);
            setFog(capped, fog);
            const strokes = [undefined, randomShape(random, map, 'stroke', 99, true), randomShape(random, map, 'stroke2', 99, false)];
            for (const [s, stroke] of strokes.entries()) {
              if (s > 0) {
                unbounded.picture.drawStroke(stroke);
                capped.picture.drawStroke(stroke);
              }
              for (const camera of cameras(random, map)) {
                const count = clearer(capped.pixels(camera), unbounded.pixels(camera));
                if (count > 0) found.push(`map ${map.width}x${map.height} ratio ${ratio} ${edgeName} fog ${f} stroke ${s} camera ${JSON.stringify(camera)}: ${count} pixels`);
              }
            }
          }
        }
        while (benches.length) benches.pop()!.destroy();
      }
    }
    expect(found).toEqual([]);
  });
});
