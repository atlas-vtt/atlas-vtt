import { dieGeometry, type DieSides } from './dieGeometry';
import type { DieAnim } from './dieMotion';
import { LANDED_AT, restHeight, travelLeft } from './dieTour';
import { qAxisAngle, qRotate, vAdd, vDot, vNormalize, vScale, vSub, type Quat, type Vec3 } from './vectorMath';

const corners = new Map<DieSides, Vec3[][]>();

/** Share the mesh's bevel with the rolling contact calculation. */
export function insetFaces(sides: DieSides): Vec3[][] {
  const cached = corners.get(sides);
  if (cached) return cached;
  const die = dieGeometry(sides);
  const bevel = sides >= 10 ? 0.073 : 0.086;
  const faces = die.faces.map((face, i) => face.map((vi) => {
    const v = die.vertices[vi]!;
    return vAdd(v, vScale(vSub(die.centers[i]!, v), bevel));
  }));
  corners.set(sides, faces);
  return faces;
}

export interface Landing {
  corners: Vec3[][];
  axis: Vec3;
  pivot: Vec3;
  angle: number;
  start: number;
  lastLeg: number;
}

/** Find the edge of the bottom face that the die would tip over on its
 * last approach. This works for the d4 too, where the result faces down. */
export function landingFor(die: DieAnim, sides: DieSides, speed: number): Landing | null {
  const faces = insetFaces(sides);
  const base = dieGeometry(sides).normals.findIndex((n) => qRotate(die.target, n)[1] < -0.999);
  if (base < 0) return null;
  const face = faces[base]!;
  let best = -Infinity;
  let axis = die.tour.rollAxis;
  let pivot = face[0]!;
  for (const [i, v] of face.entries()) {
    const a = qRotate(die.target, v);
    const b = qRotate(die.target, face[(i + 1) % face.length]!);
    const edge = vNormalize(vSub(b, a));
    const alignment = vDot(edge, die.tour.rollAxis);
    if (alignment <= best) continue;
    best = alignment;
    axis = edge;
    pivot = vScale(vAdd(a, b), 0.5);
  }
  // At the balance point the centre is directly above the edge. A little
  // momentum carries it past that point on the more energetic throws.
  const balance = Math.atan2(Math.hypot(pivot[0], pivot[2]), -pivot[1]);
  const angle = Math.min(1.09, balance * (1.2 + 0.55 * (die.tour.rockAmount - 0.13) / 0.09));
  const fall = (0.105 + 0.084 * angle) * Math.sqrt(speed);
  const { spanX, spanZ, wallX, wallZ, rollAxis } = die.tour;
  const lastLeg = Math.min(
    (wallX - Math.sign(rollAxis[2]) * die.home[0]) / Math.abs(spanX),
    (wallZ + Math.sign(rollAxis[0]) * die.home[1]) / Math.abs(spanZ),
  );
  return { corners: faces, axis, pivot, angle, start: LANDED_AT - fall / die.tour.duration, lastLeg };
}

export function smoothstep(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

export function edgeTurn(landing: Landing, s: number): Quat {
  const u = Math.max(0, (s - landing.start) / (LANDED_AT - landing.start));
  // A falling edge picks up speed right up to contact. Only a small recoil
  // remains afterwards, with no second strike.
  const angle = u < 1 ? -landing.angle * (1 - u * u)
    : 0.022 * Math.sin(Math.PI * (s - LANDED_AT) / (1 - LANDED_AT)) ** 2;
  return qAxisAngle(landing.axis, angle);
}

export function edgeGrip(landing: Landing, s: number): number {
  return smoothstep((s - 0.72) / (Math.max(0.86, landing.start) - 0.72));
}

/** Rotate around the contact edge rather than sliding the centre across
 * the table. Preserve any airborne clearance above the moving support. */
export function seatDie(die: DieAnim, s: number, x: number, y: number, z: number): Vec3 {
  const landing = die.landing;
  if (!landing || s <= 0.55) return [x, y, z];
  const down = qRotate({ ...die.q, w: -die.q.w }, [0, -1, 0]);
  let height = 0;
  for (const face of landing.corners) {
    for (const v of face) height = Math.max(height, vDot(down, v));
  }
  const lift = (restHeight(die.radius, height) - die.floor) * smoothstep((s - 0.55) / 0.18);
  die.floor += lift;
  // An outer die can still have a wall to hit while its neighbour is
  // already tipping. Keep the centre on the rail until the last bank.
  const remaining = travelLeft(s) ** die.tour.ease;
  const grip = edgeGrip(landing, s) * smoothstep((1 - remaining / landing.lastLeg) / 0.68);
  const drift = vSub(landing.pivot, qRotate(edgeTurn(landing, s), landing.pivot));
  const dx = (die.home[0] + drift[0] * die.radius - x) * grip;
  const dz = (die.home[1] + drift[2] * die.radius - z) * grip;
  return [x + dx, y + lift, z + dz];
}
