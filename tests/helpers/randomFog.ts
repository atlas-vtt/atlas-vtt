import type { FogBrushStroke, FogLassoFill, FogOperation, FogRectangleFill } from '../../src/app/types/fogTypes';

/** A seeded stream of numbers in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface RandomFogArea {
  readonly width: number;
  readonly height: number;
  /** How far past the map's edges a shape may begin. */
  readonly margin: number;
}

/** A brush stroke, a thin lasso or a rectangle somewhere on or around the map, a fifth of them moved by an offset. */
export function randomFogOperation(random: () => number, id: string, timestamp: number, area: RandomFogArea, isErasing = random() < 0.5): FogOperation {
  const px = (): number => -area.margin + random() * (area.width + 2 * area.margin);
  const py = (): number => -area.margin + random() * (area.height + 2 * area.margin);
  const offsets = random() < 0.2 ? { offsetX: (random() - 0.5) * 80, offsetY: (random() - 0.5) * 80 } : {};
  const kind = random();
  if (kind < 0.35) {
    const points = [{ x: px(), y: py() }];
    const n = 1 + Math.floor(random() * 5);
    for (let i = 1; i < n; i++) points.push({ x: points[i - 1]!.x + (random() - 0.5) * 120, y: points[i - 1]!.y + (random() - 0.5) * 120 });
    const op: FogBrushStroke = { id, kind: 'fog', type: 'brush', timestamp, isErasing, brushRadius: 1 + random() * 30, points, ...offsets };
    return op;
  }
  if (kind < 0.65) {
    const x = px();
    const y = py();
    const op: FogLassoFill = { id, kind: 'fog', type: 'lasso', timestamp, isErasing, points: [{ x, y }, { x: x + (random() - 0.3) * 150, y: y + (random() - 0.5) * 60 }, { x: x + (random() - 0.5) * 60, y: y + (random() - 0.3) * 150 }], ...offsets };
    return op;
  }
  const op: FogRectangleFill = { id, kind: 'fog', type: 'rectangle', timestamp, isErasing, x: px(), y: py(), width: 2 + random() * 150, height: 2 + random() * 150, ...offsets };
  return op;
}
