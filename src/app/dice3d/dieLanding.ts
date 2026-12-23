import { dieGeometry, type DieSides } from './dieGeometry';
import type { DieAnim } from './dieMotion';
import { LANDED_AT, restHeight, travelLeft } from './dieTour';
import { qAxisAngle, qRotate, vAdd, vDot, vNormalize, vScale, vSub, type Quat, type Vec3 } from './vectorMath';

const GRIP_START = 0.72;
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

export interface LandingTiming {
  finish: 'roll' | 'click' | 'brake';
  peak: number;
  end: number;
}

/** Chain delays need the duration before the paths and pivot edges are chosen. */
export function landingTiming(die: DieAnim, speed: number, draw: number): LandingTiming {
  if (draw < 0.7) return { finish: draw < 0.5 ? 'roll' : 'click', peak: LANDED_AT, end: 1 };
  const energy = energyOf(die);
  const scale = Math.sqrt(speed) / die.tour.duration;
  const peak = LANDED_AT + (0.31 + 0.05 * energy) * scale;
  // A taller centre of mass sits nearer the tipping point on its edge.
  // Keep the low d4 from snapping back on fast throws.
  const fall = (0.21 + 0.12 * Math.max(0.5, die.lie) + 0.06 * energy) * scale;
  return { finish: 'brake', peak, end: peak + fall };
}

function energyOf(die: DieAnim): number {
  return (die.tour.rockAmount - 0.13) / 0.09;
}

export interface Landing extends LandingTiming {
  corners: Vec3[][];
  axis: Vec3;
  pivot: Vec3;
  front: Vec3;
  overrun: number;
  angle: number;
  start: number;
  lastLeg: number;
}

/** Find the edge of the bottom face that the die would tip over on its
 * last approach. This works for the d4 too, where the result faces down. */
export function landingFor(die: DieAnim, sides: DieSides, speed: number, timing: LandingTiming): Landing | null {
  const faces = insetFaces(sides);
  const base = dieGeometry(sides).normals.findIndex((n) => qRotate(die.target, n)[1] < -0.999);
  if (base < 0) return null;
  const { finish } = timing;
  const face = faces[base]!.map((v) => qRotate(die.target, v));
  // A braking die catches its leading edge. On triangular faces the
  // opposite support is a corner, so reversing the old pivot would slide.
  const sign = finish === 'brake' ? -1 : 1;
  let best = -Infinity;
  let axis = die.tour.rollAxis;
  let pivot = face[0]!;
  for (const [i, a] of face.entries()) {
    const b = face[(i + 1) % face.length]!;
    const edge = vScale(vNormalize(vSub(b, a)), sign);
    const alignment = vDot(edge, die.tour.rollAxis);
    if (alignment <= best) continue;
    best = alignment;
    axis = edge;
    pivot = vScale(vAdd(a, b), 0.5);
  }
  const along: Vec3 = [-axis[2], 0, axis[0]];
  const front = face.reduce((a, b) => vDot(a, along) > vDot(b, along) ? a : b);
  if (finish === 'brake') pivot = face.reduce((a, b) => vDot(a, along) < vDot(b, along) ? a : b);
  const energy = energyOf(die);
  const balance = Math.atan2(-vDot(pivot, along), -pivot[1]);
  const angle = finish === 'click' ? Math.min(1.09, balance * (1.2 + 0.55 * energy)) : 0.18 + 0.16 * energy;
  const fall = (finish === 'click' ? 0.105 + 0.084 * angle : 0.19 + 0.035 * energy) * Math.sqrt(speed);
  // Start braking as the edge takes hold so the last part of the roll
  // is already losing speed when the free spin has faded.
  const start = finish === 'brake' ? GRIP_START : LANDED_AT - fall / die.tour.duration;
  // Stay short of the balance point so momentum can never suggest a reroll.
  const limit = Math.atan2(vDot(front, along), -front[1]);
  const overrun = Math.min(0.65 * limit, 0.115 + 0.105 * energy);
  const { spanX, spanZ, wallX, wallZ, rollAxis } = die.tour;
  const lastLeg = Math.min(
    (wallX - Math.sign(rollAxis[2]) * die.home[0]) / Math.abs(spanX),
    (wallZ + Math.sign(rollAxis[0]) * die.home[1]) / Math.abs(spanZ),
  );
  return { ...timing, corners: faces, axis, pivot, front, overrun, angle, start, lastLeg };
}

export function smoothstep(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

export function edgeTurn(landing: Landing, s: number): Quat {
  if (s < LANDED_AT) {
    const u = Math.max(0, (s - landing.start) / (LANDED_AT - landing.start));
    const turn = landing.finish === 'click' ? u * u : smoothstep(u);
    return qAxisAngle(landing.axis, -landing.angle * (1 - turn));
  }
  if (landing.finish === 'brake') {
    if (s < landing.peak) {
      const t = (s - LANDED_AT) / (landing.peak - LANDED_AT);
      return qAxisAngle(landing.axis, landing.overrun * smoothstep((t - 0.18) / 0.82));
    }
    // Leave the balance point gently. Most of the weight comes down
    // late, with just enough deceleration to seat the face quietly.
    const t = Math.min(1, (s - landing.peak) / (landing.end - landing.peak));
    const fall = t ** 3 * (4 - 3 * t);
    return qAxisAngle(landing.axis, landing.overrun * (1 - fall));
  }
  const u = Math.min(1, (s - LANDED_AT) / (landing.end - LANDED_AT));
  return qAxisAngle(landing.axis, landing.finish === 'click' ? 0.022 * Math.sin(Math.PI * u) ** 2 : 0);
}

export function edgeGrip(landing: Landing, s: number): number {
  return smoothstep((s - GRIP_START) / (Math.max(0.86, landing.start) - GRIP_START));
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
  const pivot = s < LANDED_AT ? landing.pivot : landing.front;
  const drift = vSub(pivot, qRotate(edgeTurn(landing, s), pivot));
  const dx = (die.home[0] + drift[0] * die.radius - x) * grip;
  const dz = (die.home[1] + drift[2] * die.radius - z) * grip;
  return [x + dx, y + lift, z + dz];
}
