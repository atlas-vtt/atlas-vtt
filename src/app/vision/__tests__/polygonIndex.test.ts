import { describe, expect, it } from 'vitest';
import { edgesWithin, insidePolygon } from '../polygonIndex';
import { computeVisibility, pointInPolygon, type Polygon } from '../visibility';
import type { WallSegment } from '../../types/wallTypes';

function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Points on and around the polygon's corners and edges, where rounding decides, and anywhere in its box. */
function probes(polygon: Polygon, random: () => number): { x: number; y: number }[] {
  const points = polygon.flatMap((p, i) => {
    const q = polygon[(i + 1) % polygon.length]!;
    const t = random();
    return [p, { x: p.x + 1e-9, y: p.y }, { x: p.x, y: p.y - 1e-9 }, { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }];
  });
  for (let i = 0; i < 200; i++) points.push({ x: -50 + random() * 700, y: -50 + random() * 500 });
  return [...points, { x: Number.NaN, y: 10 }, { x: 10, y: Number.NaN }];
}

function expectSameAnswers(polygon: Polygon, random: () => number): void {
  for (const point of probes(polygon, random)) {
    // Twice: the first question is answered without the index, every later one with it.
    expect(insidePolygon(point, polygon)).toBe(pointInPolygon(point, polygon));
    expect(insidePolygon(point, polygon)).toBe(pointInPolygon(point, polygon));
  }
}

/** A hall of 300 short walls seen from its middle: some 700 corners, and long edges along the shadows. */
function crowdedView(random: () => number): Polygon {
  const walls: WallSegment[] = Array.from({ length: 300 }, (_, i) => {
    const p1 = { x: random() * 600, y: random() * 400 };
    return { id: `c${i}`, kind: 'wall', type: 'solid', p1, p2: { x: p1.x + (random() - 0.5) * 30, y: p1.y + (random() - 0.5) * 30 } } as WallSegment;
  });
  return computeVisibility({ x: 300, y: 200 }, 380, walls);
}

describe('edgesWithin', () => {
  it('tells of every edge whose box comes near the place, once, first and later', () => {
    const random = rng(23);
    const square = [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 400 }, { x: 0, y: 400 }];
    for (const outline of [crowdedView(random), square]) {
      for (let k = 0; k < 120; k++) {
        const at = { x: random() * 600, y: random() * 400 };
        const limit = 1 + random() * 40;
        const near = outline.flatMap((b, i) => {
          const a = outline[(i + outline.length - 1) % outline.length]!;
          const beside = Math.min(a.x, b.x) < at.x + limit && Math.max(a.x, b.x) > at.x - limit && Math.min(a.y, b.y) < at.y + limit && Math.max(a.y, b.y) > at.y - limit;
          return beside ? [[a.x, a.y, b.x, b.y, i]] : [];
        });
        const told: number[][] = [];
        edgesWithin(outline, at, limit, (...edge) => told.push(edge));
        expect(told.sort((p, q) => p[4]! - q[4]!)).toEqual(near);
      }
    }
  });
});

describe('insidePolygon', () => {
  it('reads few of the corners of a long outline', () => {
    const outline = crowdedView(rng(5));
    let read = 0;
    const counted = new Proxy(outline, { get: (target, key, self) => { if (typeof key === 'string' && /^\d+$/.test(key)) read++; return Reflect.get(target, key, self) as unknown; } });
    for (let k = 0; k < 50; k++) insidePolygon({ x: 100 + k * 7, y: 60 + k * 5 }, counted);
    // The whole outline is read for the first question, and to lay it out for the second.
    expect(outline.length).toBeGreaterThan(400);
    expect(read).toBeLessThan(outline.length * 5);
  });


  it('answers as pointInPolygon on random polygons, level edges, repeated corners and ends that are no number', () => {
    const random = rng(7);
    for (let trial = 0; trial < 60; trial++) {
      const n = 3 + Math.floor(random() * 80);
      const grid = trial % 3 === 0;
      const polygon = Array.from({ length: n }, () => ({ x: grid ? Math.round(random() * 12) * 50 : random() * 600, y: grid ? Math.round(random() * 8) * 50 : random() * 400 }));
      if (trial % 5 === 0) polygon.push({ ...polygon[0]! }, { x: Number.NaN, y: 100 }, { x: 200, y: Number.NaN });
      expectSameAnswers(polygon, random);
    }
    expectSameAnswers([{ x: 0, y: 5 }, { x: 10, y: 5 }, { x: 20, y: 5 }], random);
    expectSameAnswers([{ x: 0, y: 0 }, { x: 10, y: Number.POSITIVE_INFINITY }, { x: 20, y: 0 }], random);
  });

  it('answers as pointInPolygon on what walls leave of sight', () => {
    const random = rng(11);
    for (let trial = 0; trial < 10; trial++) {
      const walls: WallSegment[] = Array.from({ length: 40 }, (_, i) => {
        const p1 = { x: random() * 600, y: random() * 400 };
        return { id: `w${i}`, kind: 'wall', type: 'solid', p1, p2: { x: p1.x + (random() - 0.5) * 200, y: p1.y + (random() - 0.5) * 200 } } as WallSegment;
      });
      expectSameAnswers(computeVisibility({ x: 300, y: 200 }, 250 + random() * 400, walls), random);
    }
    expectSameAnswers(crowdedView(random), random);
  });
});
