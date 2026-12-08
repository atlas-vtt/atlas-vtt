import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_FOG_EDGE, HARD_FOG_EDGE, type FogEdge } from '../../src/app/fog/fogEdge';
import { FogCanvasCompositor } from '../../src/app/pixi/fog/FogCanvasCompositor';
import type { FogBrushStroke, FogLassoFill, FogOperation, FogRectangleFill } from '../../src/app/types/fogTypes';
import { canvasAlpha, staleTexels } from '../helpers/fogCanvasReadback';
import { fogPictureBench, type FogPictureBench } from '../helpers/fogPictureBench';
import { randomFogOperation, seededRandom } from '../helpers/randomFog';

/**
 * The fog's texture holds exactly what its canvas holds after every change: an edit draws the canvas
 * anew only inside the part it can change, and the texture takes that very part. Random strokes,
 * edits, removals and redraws, on every edge and on a map beyond the budget.
 */
type Fog = Record<string, FogOperation>;
type Budget = { fogCanvasSide: number; fogCanvasPixels: number };
const MAP = { width: 300, height: 220 };
const cover: FogRectangleFill = { id: 'cover', kind: 'fog', type: 'rectangle', timestamp: 0, isErasing: false, x: 0, y: 0, width: MAP.width, height: MAP.height };
const UNBOUNDED: Budget = { fogCanvasSide: Infinity, fogCanvasPixels: Infinity };
const CAPPED: Budget = { fogCanvasSide: Infinity, fogCanvasPixels: 150 * 130 };
const SOFT_40: FogEdge = { style: 'soft', width: 40 };
const SOFT_120: FogEdge = { style: 'soft', width: 120 };

const benches: FogPictureBench[] = [];
afterEach(() => {
  while (benches.length) benches.pop()!.destroy();
});

const stale = (b: FogPictureBench): number => staleTexels(b.renderer, b.picture.sprite.texture);

/** A rectangle of negative size spanning the same area, as a file edited by hand may hold it; other shapes as they are. */
const flippedShapes = new WeakMap<FogOperation, FogOperation>();
function flipped(op: FogOperation): FogOperation {
  if (op.type !== 'rectangle' || op.id === 'cover') return op;
  const made = flippedShapes.get(op) ?? { ...op, x: op.x + op.width, y: op.y + op.height, width: -op.width, height: -op.height };
  flippedShapes.set(op, made);
  return made;
}

/**
 * Forty random steps from a covered map: strokes under way or given up, shapes added or taken away,
 * redraws, renders. The steps that left the texture stale; with `flip`, every rectangle is given with a
 * negative size, and also the steps after which the canvas differs from one given them as drawn. A
 * stroke under way comes from the tools, which put a rectangle's corners the right way round: its
 * picture is not compared.
 */
async function staleSteps(seed: number, edge: FogEdge, budget: Budget, flip = false): Promise<string[]> {
  const random = seededRandom(seed);
  const area = { ...MAP, margin: 230 };
  const b = await fogPictureBench({ map: MAP, fog: { cover }, edge, canvasBudget: budget });
  const twin = flip ? await fogPictureBench({ map: MAP, fog: { cover }, edge, canvasBudget: budget }) : null;
  benches.push(b, ...(twin ? [twin] : []));
  const shown = flip ? flipped : (op: FogOperation): FogOperation => op;
  const both = (act: (bench: FogPictureBench, as: (op: FogOperation) => FogOperation) => void): void => {
    act(b, shown);
    if (twin) act(twin, (op) => op);
  };
  b.pixels({ x: 0, y: 0, side: 300 });
  const found = stale(b) > 0 ? ['the first picture'] : [];
  let fog: Fog = { cover };
  let id = 0;
  let flippedStroke = false;
  const shape = (): FogOperation => randomFogOperation(random, `op${++id}`, id, area);
  for (let step = 0; step < 40; step++) {
    const what = random();
    if (what < 0.4) {
      const stroke = random() < 0.75 ? [shape()] : [shape(), shape()];
      both((bench, as) => bench.picture.drawStroke(stroke.length === 1 ? as(stroke[0]!) : stroke.map(as)));
      flippedStroke = flip && stroke.some((op) => op.type === 'rectangle');
    } else if (what < 0.5) {
      both((bench) => bench.picture.drawStroke(undefined));
      flippedStroke = false;
    } else if (what < 0.85) {
      const kept = Object.keys(fog).filter((key) => key !== 'cover');
      if (what >= 0.75 && kept.length === 0) continue;
      flippedStroke = false;
      if (what < 0.75) {
        const op = shape();
        fog = { ...fog, [op.id]: op };
      } else {
        const { [kept[Math.floor(random() * kept.length)]!]: _gone, ...rest } = fog;
        fog = rest;
      }
      const next = fog;
      both((bench, as) => bench.edit(Object.fromEntries(Object.entries(next).map(([key, op]) => [key, as(op)]))));
    } else if (what < 0.93) {
      both((bench) => bench.picture.drawCommitted());
      flippedStroke = false;
    } else both((bench) => bench.pixels({ x: 0, y: 0, side: 300 }));
    const texels = stale(b);
    if (texels > 0) found.push(`seed ${seed} step ${step}: ${texels} texels`);
    if (twin && !flippedStroke) {
      const drawn = canvasAlpha(b.picture.sprite.texture.source.resource as HTMLCanvasElement);
      const wanted = canvasAlpha(twin.picture.sprite.texture.source.resource as HTMLCanvasElement);
      const apart = drawn.reduce((count, alpha, i) => count + (alpha === wanted[i] ? 0 : 1), 0);
      if (apart > 0) found.push(`seed ${seed} step ${step}: ${apart} pixels apart from the rectangles drawn the right way round`);
    }
  }
  return found;
}

describe('the fog\'s texture against its canvas over random changes', () => {
  for (const [edgeName, edge] of [['hard', HARD_FOG_EDGE], ['crackled', DEFAULT_FOG_EDGE], ['soft 40', SOFT_40], ['soft 120', SOFT_120]] as const) {
    for (const [budgetName, budget] of [['within the budget', UNBOUNDED], ['beyond it', CAPPED]] as const) {
      it(`${edgeName}, ${budgetName}`, async () => {
        const found: string[] = [];
        for (let seed = 1; seed <= 12; seed++) {
          found.push(...await staleSteps(seed * 7919 + edgeName.length, edge, budget));
          while (benches.length) benches.pop()!.destroy();
        }
        expect(found).toEqual([]);
      });
    }
  }

  it('rectangles of negative size, drawn and taken as the same rectangles the right way round', async () => {
    const found: string[] = [];
    for (let seed = 1; seed <= 8; seed++) {
      found.push(...await staleSteps(seed * 104729, HARD_FOG_EDGE, UNBOUNDED, true));
      while (benches.length) benches.pop()!.destroy();
    }
    expect(found).toEqual([]);
  });

  // Seeds whose runs once left the texture stale in an edit, when the canvas was drawn whole and only the changed part taken
  it.each([
    [55437, HARD_FOG_EDGE, UNBOUNDED], [15842, HARD_FOG_EDGE, UNBOUNDED], [71275, HARD_FOG_EDGE, CAPPED],
    [47518, HARD_FOG_EDGE, CAPPED], [79200, DEFAULT_FOG_EDGE, UNBOUNDED], [71279, SOFT_120, UNBOUNDED],
  ] as const)('the run of seed %s', async (seed, edge, budget) => {
    expect(await staleSteps(seed, edge, budget)).toEqual([]);
  });
});

/** One more reveal or hide on or near the map: a brush stroke, a thin lasso or a rectangle. */
function nearShape(random: () => number, id: string, timestamp: number, isErasing: boolean): FogOperation {
  const px = (): number => -20 + random() * (MAP.width + 40);
  const py = (): number => -20 + random() * (MAP.height + 40);
  const kind = random();
  if (kind < 0.35) {
    const points = [{ x: px(), y: py() }];
    const n = 1 + Math.floor(random() * 4);
    for (let i = 1; i < n; i++) points.push({ x: points[i - 1]!.x + (random() - 0.5) * 100, y: points[i - 1]!.y + (random() - 0.5) * 100 });
    const op: FogBrushStroke = { id, kind: 'fog', type: 'brush', timestamp, isErasing, brushRadius: 1 + random() * 30, points };
    return op;
  }
  if (kind < 0.65) {
    const x = px();
    const y = py();
    const op: FogLassoFill = { id, kind: 'fog', type: 'lasso', timestamp, isErasing, points: [{ x, y }, { x: x + (random() - 0.3) * 120, y: y + (random() - 0.5) * 50 }, { x: x + (random() - 0.5) * 50, y: y + (random() - 0.3) * 120 }] };
    return op;
  }
  const op: FogRectangleFill = { id, kind: 'fog', type: 'rectangle', timestamp, isErasing, x: px(), y: py(), width: 1 + random() * 150, height: 1 + random() * 150 };
  return op;
}

describe('the fog\'s texture after one more reveal or hide on the map', () => {
  it.each([['a hard edge', HARD_FOG_EDGE, UNBOUNDED], ['the crackled edge', DEFAULT_FOG_EDGE, UNBOUNDED], ['a hard edge beyond the budget', HARD_FOG_EDGE, CAPPED]] as const)('holds its canvas in every one of 240 edits, %s', async (_name, edge, budget) => {
    const b = await fogPictureBench({ map: MAP, fog: { cover }, edge, canvasBudget: budget });
    benches.push(b);
    b.pixels({ x: -200, y: -200, side: 700 });
    const staleEdits: string[] = [];
    for (let seed = 1; seed <= 40; seed++) {
      const random = seededRandom(seed * 31337);
      let fog: Fog = { cover };
      // Another scene: drawn and taken whole
      b.picture.clear();
      b.store.setState((state) => ({ objects: { ...state.objects, fog } }));
      b.picture.drawCommitted();
      for (let i = 1; i <= 6; i++) {
        fog = { ...fog, [`op${i}`]: nearShape(random, `op${i}`, i, random() < 0.7) };
        b.edit(fog);
        b.picture.endFade();
        const texels = stale(b);
        if (texels > 0) staleEdits.push(`seed ${seed} edit ${i}: ${texels} texels`);
      }
    }
    expect(staleEdits).toEqual([]);
  });
});

describe('a part of the fog\'s canvas drawn anew', () => {
  it('is the whole canvas for a hard edge without a stroke, drawn as a whole redraw draws it', () => {
    const make = (): FogCanvasCompositor => new FogCanvasCompositor({ x: -200, y: -200, width: 700, height: 620 }, 0.5);
    const parts = make();
    const whole = make();
    const random = seededRandom(7);
    let fog: Fog = { cover };
    parts.composite(fog);
    const { width, height } = parts.getCanvas();
    for (let i = 1; i <= 20; i++) {
      fog = { ...fog, [`op${i}`]: randomFogOperation(random, `op${i}`, i, { ...MAP, margin: 60 }) };
      const stroke = randomFogOperation(random, 's', 99, { ...MAP, margin: 60 });
      const rect = { x: Math.floor(random() * (width - 20)), y: Math.floor(random() * (height - 20)), width: 20, height: 20 };
      expect(parts.compositeIn(rect, fog, stroke)).toEqual({ changed: rect, drawn: true });
      expect(parts.compositeIn(rect, fog)).toEqual({ changed: { x: 0, y: 0, width, height }, drawn: true });
      whole.composite(fog);
      expect(canvasAlpha(parts.getCanvas())).toEqual(canvasAlpha(whole.getCanvas()));
    }
    parts.destroy();
    whole.destroy();
  });

  it.each([['a hard edge with a stroke under way', 0], ['the crackled edge', DEFAULT_FOG_EDGE.width], ['the widest soft edge', 300]] as const)('leaves every pixel outside it as it was, %s', (_name, edgeWidth) => {
    const map = { x: 0, y: 0, ...MAP };
    const compositor = new FogCanvasCompositor({ x: -200, y: -200, width: 700, height: 620 }, 0.5);
    compositor.setEdgeWidth(edgeWidth, () => map);
    const random = seededRandom(edgeWidth + 1);
    let fog: Fog = { cover };
    compositor.composite(fog);
    const { width, height } = compositor.getCanvas();
    for (let i = 1; i <= 20; i++) {
      fog = { ...fog, [`op${i}`]: randomFogOperation(random, `op${i}`, i, { ...MAP, margin: 60 }) };
      const before = canvasAlpha(compositor.getCanvas());
      const x = Math.floor(random() * (width - 20));
      const y = Math.floor(random() * (height - 20));
      const rect = { x, y, width: 1 + Math.floor(random() * (width - x)), height: 1 + Math.floor(random() * (height - y)) };
      // A hard edge is drawn in parts only while a stroke is under way
      const stroke = edgeWidth === 0 ? randomFogOperation(random, 's', 99, { ...MAP, margin: 60 }) : undefined;
      expect(compositor.compositeIn(rect, fog, stroke)).toEqual({ changed: rect, drawn: true });
      const after = canvasAlpha(compositor.getCanvas());
      let outside = 0;
      for (let p = 0; p < after.length; p++) {
        const px = p % width;
        const py = Math.floor(p / width);
        const within = px >= rect.x && px < rect.x + rect.width && py >= rect.y && py < rect.y + rect.height;
        if (!within && after[p] !== before[p]) outside++;
      }
      expect(outside).toBe(0);
    }
    compositor.destroy();
  });
});
