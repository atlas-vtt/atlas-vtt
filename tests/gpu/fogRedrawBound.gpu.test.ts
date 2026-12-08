import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_FOG_EDGE, HARD_FOG_EDGE, type FogEdge } from '../../src/app/fog/fogEdge';
import type { FogOperation, FogRectangleFill } from '../../src/app/types/fogTypes';
import { canvasAlpha, wholeFogCanvas } from '../helpers/fogCanvasReadback';
import { fogPictureBench, type FogPictureBench } from '../helpers/fogPictureBench';
import { randomFogOperation, seededRandom } from '../helpers/randomFog';

/**
 * An edit draws the fog's canvas anew only where it can change it, and leaves every other pixel as an
 * earlier redraw left it. Chromium antialiases an outline a little differently whatever else is drawn
 * with it and wherever the canvas it is drawn on ends, so the canvas may differ from a redraw of the
 * whole fog on outline pixels: by no more than one whole redraw differs from the one before it away
 * from the change, however many edits come before, and never showing more of a map beyond the budget
 * than that. A hard edge is drawn in parts only while a stroke is under way, and its commit leaves the
 * canvas exactly as a whole redraw has it.
 */
type Fog = Record<string, FogOperation>;
const MAP = { width: 300, height: 220 };
const AREA = { ...MAP, margin: 60 };
const cover: FogRectangleFill = { id: 'cover', kind: 'fog', type: 'rectangle', timestamp: 0, isErasing: false, x: 0, y: 0, width: MAP.width, height: MAP.height };
const UNBOUNDED = { fogCanvasSide: Infinity, fogCanvasPixels: Infinity };
const CAPPED = { fogCanvasSide: Infinity, fogCanvasPixels: 150 * 130 };
const SEEDS = 12;
const EDITS = 60;
/** Edits counted together: the largest difference within each such run shows whether it grows. */
const WINDOW = 15;

const benches: FogPictureBench[] = [];
afterEach(() => {
  while (benches.length) benches.pop()!.destroy();
});

interface Apart {
  /** The largest difference of a pixel's alpha from the whole redraw's, either way, over each run of `WINDOW` edits. */
  readonly windows: readonly number[];
  /** The most fog a pixel holds less than the whole redraw's. */
  readonly clearer: number;
  /** Differing pixels that are solid or open in both pictures. */
  readonly offOutline: number;
  /** The largest difference of one whole redraw from the one before it, outside the box of the edit between them, over each run of `WINDOW` edits. */
  readonly flicker: readonly number[];
  /** The largest difference of a pixel's alpha from a whole redraw's with the same stroke on it, while a stroke is under way. */
  readonly stroke: number;
}

/**
 * A shape added or one taken away, a stroke drawn under way step by step before it is added, as the
 * tools do; `step` is told each stroke under way shown.
 */
function nextFog(random: () => number, fog: Fog, edit: number, b: FogPictureBench, step: (stroke: FogOperation) => void): Fog {
  const kept = Object.keys(fog).filter((key) => key !== 'cover');
  if (kept.length > 0 && random() < 0.3) {
    const { [kept[Math.floor(random() * kept.length)]!]: _gone, ...rest } = fog;
    return rest;
  }
  const id = `op${edit}`;
  const op = randomFogOperation(random, id, edit + 1, AREA);
  if (random() < 0.5) {
    for (const share of [0.3, 0.6, 1]) {
      const stroke = op.type === 'brush' ? { ...op, points: op.points.slice(0, Math.max(1, Math.round(op.points.length * share))) } : op;
      b.picture.drawStroke(stroke);
      step(stroke);
    }
  }
  return { ...fog, [id]: op };
}

async function apartFromWhole(edge: FogEdge, budget: typeof UNBOUNDED): Promise<Apart> {
  const windows = new Array<number>(EDITS / WINDOW).fill(0);
  const flicker = new Array<number>(EDITS / WINDOW).fill(0);
  let clearer = 0, offOutline = 0, stroke = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const random = seededRandom(seed * 7919 + edge.width);
    let fog: Fog = { cover };
    const b = await fogPictureBench({ map: MAP, fog, edge, canvasBudget: budget });
    benches.push(b);
    const whole = wholeFogCanvas(MAP, edge, budget);
    const canvas = b.picture.sprite.texture.source.resource as HTMLCanvasElement;
    let before = whole.draw(fog);
    for (let edit = 0; edit < EDITS; edit++) {
      const was = fog;
      fog = nextFog(random, fog, edit, b, (shown) => {
        if (!b.picture.showsStroke) return;
        const drawn = canvasAlpha(canvas);
        const wanted = whole.draw(fog, shown);
        for (let i = 0; i < drawn.length; i++) stroke = Math.max(stroke, Math.abs(wanted[i]! - drawn[i]!));
      });
      b.edit(fog);
      b.picture.endFade();
      const drawn = canvasAlpha(canvas);
      const wanted = whole.draw(fog);
      for (let i = 0; i < drawn.length; i++) {
        const d = wanted[i]! - drawn[i]!;
        if (d === 0) continue;
        windows[Math.floor(edit / WINDOW)] = Math.max(windows[Math.floor(edit / WINDOW)]!, Math.abs(d));
        clearer = Math.max(clearer, d);
        if ((wanted[i] === 0 || wanted[i] === 255) && (drawn[i] === 0 || drawn[i] === 255)) offOutline++;
      }
      flicker[Math.floor(edit / WINDOW)] = Math.max(flicker[Math.floor(edit / WINDOW)]!, whole.flicker(was, fog, before, wanted));
      before = wanted;
    }
    whole.destroy();
    while (benches.length) benches.pop()!.destroy();
  }
  return { windows, clearer, offOutline, flicker, stroke };
}

describe('the fog\'s canvas against a redraw of the whole fog, over runs of edits', () => {
  it.each([
    ['a hard edge', HARD_FOG_EDGE, UNBOUNDED, 0, 24],
    ['a hard edge beyond the budget', HARD_FOG_EDGE, CAPPED, 0, 48],
    ['the crackled edge', DEFAULT_FOG_EDGE, UNBOUNDED, 8, 8],
    ['the crackled edge beyond the budget', DEFAULT_FOG_EDGE, CAPPED, 12, 12],
    ['a soft edge of 40', { style: 'soft', width: 40 } satisfies FogEdge, UNBOUNDED, 8, 8],
    ['the widest soft edge', { style: 'soft', width: 300 } satisfies FogEdge, UNBOUNDED, 8, 8],
  ] as const)('%s', async (name, edge, budget, bound, strokeBound) => {
    const apart = await apartFromWhole(edge, budget);
    console.info(`[fogRedrawBound] ${name}: ${JSON.stringify(apart)}`);
    // No pixel solid or open in both pictures differs, outline pixels differ within the same bound in the last
    // edits as in the first, and a pixel shows no more of the map than whole redraws differ among themselves
    expect(apart.offOutline).toBe(0);
    for (const most of apart.windows) expect(most).toBeLessThanOrEqual(bound);
    expect(apart.clearer).toBeLessThanOrEqual(Math.max(...apart.flicker, 3));
    expect(apart.stroke).toBeLessThanOrEqual(strokeBound);
  });
});
