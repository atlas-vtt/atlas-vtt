import type { Point } from '../types/visionTypes';
import type { Polygon } from './visibility';

/**
 * A sight shadow's soft edge: from wall corner `a`, along the shadow edge `e` (unit, away
 * from the viewer), opening by `phi` radians towards `side` (+1 = increasing angle), which
 * is always the side the viewer sees.
 */
export interface SightWedge {
  a: Point;
  e: Point;
  side: 1 | -1;
  phi: number;
}

/** Widest wedge, so a corner right next to the token does not grey out half the view. */
const MAX_PHI = 1.2;

/** Radial edges whose nearer end lies this close to the viewer (or its own space) are a vision cone's edges. */
const CONE_EDGE = 1;

/**
 * Radial polygon edges are sight shadows cast by a wall corner (the nearer end). The sweep
 * saw past the corner on the side of the far end, so that is where the wedge opens. A vision
 * cone's edges start at the viewer, or at the edge of its own space (`apex`, see `VisionCone`),
 * and stay hard; so do shadow edges within that space, which the viewer's own art covers.
 */
export function sightWedges(origin: Point, polygon: Polygon, radius: number, apex = 0): SightWedge[] {
  const n = polygon.length;
  if (n < 2) return [];
  const wedges: SightWedge[] = [];
  const ox = origin.x;
  const oy = origin.y;
  const minDist = apex + CONE_EDGE;
  const minDistFloor = Math.max(0, minDist - 1e-6);
  const minDistFloorSq = minDistFloor * minDistFloor;
  let dx0 = polygon[0]!.x - ox;
  let dy0 = polygon[0]!.y - oy;
  let r0sq = dx0 * dx0 + dy0 * dy0;
  for (let i = 0; i + 1 < n; i++) {
    const p1 = polygon[i + 1]!;
    const dx1 = p1.x - ox;
    const dy1 = p1.y - oy;
    const r1sq = dx1 * dx1 + dy1 * dy1;
    // Fast rejection: |r1 - r0| >= 1 implies (r1^2 - r0^2)^2 = (r1 - r0)^2 * (r0 + r1)^2 >= r0^2 + r1^2,
    // and |sin(dtheta)| <= 1e-4 implies dot > 0 and cross^2 <= 1e-8 * r0^2 * r1^2.
    const drSq = r1sq - r0sq;
    if (drSq * drSq >= 0.9999 * (r0sq + r1sq) && r0sq >= minDistFloorSq && r1sq >= minDistFloorSq) {
      const dot = dx0 * dx1 + dy0 * dy1;
      if (dot > 0) {
        const cross = dx0 * dy1 - dy0 * dx1;
        if (cross * cross <= 1.0002e-8 * r0sq * r1sq) {
          const a0 = Math.atan2(dy0, dx0);
          const a1 = Math.atan2(dy1, dx1);
          const d0 = Math.hypot(dx0, dy0);
          const d1 = Math.hypot(dx1, dy1);
          if (Math.abs(a1 - a0) <= 1e-4 && Math.abs(d1 - d0) >= 1 && Math.min(d0, d1) >= minDist) {
            const nearFirst = d0 < d1;
            const a = nearFirst ? polygon[i]! : p1;
            const d = Math.max(nearFirst ? d0 : d1, 1e-6);
            wedges.push({
              a,
              e: { x: (a.x - ox) / d, y: (a.y - oy) / d },
              side: nearFirst ? 1 : -1,
              phi: Math.min(Math.atan(radius / Math.max(d, 1)), MAX_PHI),
            });
          }
        }
      }
    }
    dx0 = dx1;
    dy0 = dy1;
    r0sq = r1sq;
  }
  return wedges;
}
