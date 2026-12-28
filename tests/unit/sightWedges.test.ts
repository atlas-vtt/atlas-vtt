import { describe, expect, it } from 'vitest';
import { sightWedges, type SightWedge } from '../../src/app/vision/sightWedges';
import type { Point } from '../../src/app/types/visionTypes';
import type { Polygon } from '../../src/app/vision/visibility';

/** Reference implementation matching the original atan2/hypot scan. */
function referenceWedges(origin: Point, polygon: Polygon, radius: number, apex = 0): SightWedge[] {
  const wedges: SightWedge[] = [];
  const angle = polygon.map((p) => Math.atan2(p.y - origin.y, p.x - origin.x));
  const dist = polygon.map((p) => Math.hypot(p.x - origin.x, p.y - origin.y));
  for (let i = 0; i + 1 < polygon.length; i++) {
    if (Math.abs(angle[i + 1]! - angle[i]!) > 1e-4 || Math.abs(dist[i + 1]! - dist[i]!) < 1) continue;
    if (Math.min(dist[i]!, dist[i + 1]!) < apex + 1) continue;
    const nearFirst = dist[i]! < dist[i + 1]!;
    const a = polygon[nearFirst ? i : i + 1]!;
    const d = Math.max(dist[nearFirst ? i : i + 1]!, 1e-6);
    wedges.push({
      a,
      e: { x: (a.x - origin.x) / d, y: (a.y - origin.y) / d },
      side: nearFirst ? 1 : -1,
      phi: Math.min(Math.atan(radius / Math.max(d, 1)), 1.2),
    });
  }
  return wedges;
}

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('sightWedges', () => {
  it('matches reference atan2/hypot wedges identically across radial, cone, and seam edges', () => {
    const rng = makeRng(42);
    const origin: Point = { x: 500, y: 300 };
    const angles = [0, 0.3, Math.PI / 2, Math.PI - 1e-5, -Math.PI + 1e-5, -1.2, 2.7];
    for (const apex of [0, 25]) {
      for (let trial = 0; trial < 200; trial++) {
        const polygon: Point[] = [];
        for (let k = 0; k < 24; k++) {
          const theta = k < angles.length ? angles[k]! : (rng() * 2 - 1) * Math.PI;
          const r = rng() < 0.15 ? apex + rng() * 1.5 : 20 + rng() * 600;
          polygon.push({ x: origin.x + Math.cos(theta) * r, y: origin.y + Math.sin(theta) * r });
          if (rng() < 0.3) {
            const delta = (rng() - 0.5) * 3e-4;
            const r2 = r + (rng() < 0.5 ? 50 + rng() * 200 : -(50 + rng() * 200));
            if (r2 >= 0) polygon.push({ x: origin.x + Math.cos(theta + delta) * r2, y: origin.y + Math.sin(theta + delta) * r2 });
          }
        }
        const radius = 35;
        expect(sightWedges(origin, polygon, radius, apex)).toEqual(referenceWedges(origin, polygon, radius, apex));
      }
    }
  });
});
