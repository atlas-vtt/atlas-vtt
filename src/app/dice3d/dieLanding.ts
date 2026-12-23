import { dieGeometry, type DieSides } from './dieGeometry';
import type { DieAnim } from './dieMotion';
import { LANDED_AT, restHeight, travelLeft } from './dieTour';
import { qAxisAngle, qMul, qRotate, vAdd, vDot, vNormalize, vScale, vSub, type Quat, type Vec3 } from './vectorMath';

export const CONTACT_START = 0.55;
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
  approach: Vec3;
  rear: number;
  height: number;
  front: Vec3;
  overrun: number;
  reserve: number;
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
  const { spanX, spanZ, wallX, wallZ, rollAxis } = die.tour;
  const direction: Vec3 = [-rollAxis[2], 0, rollAxis[0]];
  const rear = Math.max(...face.map((v) => -vDot(v, direction)));
  const height = -face[0]![1];
  // The forward lean needs a real leading edge. The approach can
  // roll over a corner without steering the die to line up with one.
  let axis = rollAxis;
  const front = face.reduce((a, b) => vDot(a, direction) > vDot(b, direction) ? a : b);
  if (finish === 'brake') {
    let best = -Infinity;
    for (const [i, a] of face.entries()) {
      const edge = vNormalize(vSub(a, face[(i + 1) % face.length]!));
      const alignment = vDot(edge, rollAxis);
      if (alignment <= best) continue;
      best = alignment;
      axis = edge;
    }
  }
  const along: Vec3 = [-axis[2], 0, axis[0]];
  const energy = energyOf(die);
  const balance = Math.atan2(rear, height);
  const angle = Math.min(1.09, balance * (1.2 + 0.55 * energy));
  const start = LANDED_AT - (0.105 + 0.084 * angle) * Math.sqrt(speed) / die.tour.duration;
  // Stay short of the balance point so momentum can never suggest a reroll.
  const limit = Math.atan2(vDot(front, along), -front[1]);
  const overrun = Math.min(0.86 * limit, (0.15 + 0.06 * energy) * (1 + 0.75 * limit));
  const lastLeg = Math.hypot(spanX, spanZ) / die.radius * Math.min(
    travelLeft(CONTACT_START) ** die.tour.ease,
    (wallX - Math.sign(rollAxis[2]) * die.home[0]) / Math.abs(spanX),
    (wallZ + Math.sign(rollAxis[0]) * die.home[1]) / Math.abs(spanZ),
  );
  // The ramp takes at most twice this fraction out of forward speed.
  // Stay below half so even a short run from the wall cannot reverse.
  const reserve = finish === 'click' ? Math.min(height * angle, 0.45 * lastLeg) : 0;
  return { ...timing, corners: faces, axis, approach: rollAxis, rear, height, front, overrun, reserve, start, lastLeg };
}

export function smoothstep(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

/** Keep the bank and its velocity intact. Only the last straight leg
 * can trade travel for a click or carry momentum through the flat face. */
function extraDistance(landing: Landing, s: number, distance: number): number {
  if (distance >= landing.lastLeg || landing.finish === 'roll') return 0;
  if (landing.finish === 'brake') {
    // At flat contact the horizontal speed is the angular speed times
    // the height of the centre above the new pivot.
    const speed = 2 * landing.overrun * landing.height / (landing.peak - LANDED_AT);
    const carry = speed * (LANDED_AT - s) * (1 - (distance / landing.lastLeg) ** 2);
    return Math.hypot(distance, carry) - distance;
  }
  const u = Math.max(0, (s - landing.start) / (LANDED_AT - landing.start));
  return landing.reserve * (1 - distance / landing.lastLeg) ** 2 * (1 - u * u);
}

/** Invert the horizontal arc of the centre about the lowest corner.
 * Beyond balance the die is still tumbling. Limit the turn on long paths
 * while matching the slope where the corner starts carrying the weight. */
export function rollingAngle(landing: Landing, s: number, distance: number): number {
  const { height, rear } = landing;
  const remaining = distance + extraDistance(landing, s, distance);
  const offset = (remaining - rear) / Math.hypot(height, rear);
  return Math.atan2(rear, height) + (offset < 0 ? Math.asin(offset) : 2.4 * Math.tanh(offset / 2.4));
}

export function edgeTurn(landing: Landing, s: number): Quat {
  if (landing.finish === 'brake') {
    if (s < landing.peak) {
      const t = (s - LANDED_AT) / (landing.peak - LANDED_AT);
      // Start with the incoming speed. Both halves reach zero velocity
      // and zero acceleration on the edge, with no frozen frames.
      const remaining = (1 - t) ** 3;
      const rise = 1 - remaining * (1 + t);
      // An oblique throw meets one corner first. Pass the turn onto
      // the whole edge as the last sideways momentum dies away.
      const corner = rise * remaining;
      return qMul(qAxisAngle(landing.approach, landing.overrun * corner),
        qAxisAngle(landing.axis, landing.overrun * (rise - corner)));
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

/** Rotate around the contact edge rather than sliding the centre across
 * the table. Preserve any airborne clearance above the moving support. */
export function seatDie(die: DieAnim, s: number, x: number, y: number, z: number): Vec3 {
  const landing = die.landing;
  if (!landing || s <= CONTACT_START) return [x, y, z];
  const down = qRotate({ ...die.q, w: -die.q.w }, [0, -1, 0]);
  let height = 0;
  for (const face of landing.corners) {
    for (const v of face) height = Math.max(height, vDot(down, v));
  }
  const lift = (restHeight(die.radius, height) - die.floor) * smoothstep((s - CONTACT_START) / 0.18);
  die.floor += lift;
  if (s < LANDED_AT) {
    if (landing.finish === 'roll') return [x, y + lift, z];
    const { spanX, spanZ, ease, rollAxis } = die.tour;
    const distance = Math.hypot(spanX, spanZ) * travelLeft(s) ** ease / die.radius;
    const extra = extraDistance(landing, s, distance) * die.radius;
    return [x + rollAxis[2] * extra, y + lift, z - rollAxis[0] * extra];
  }
  const drift = vSub(landing.front, qRotate(edgeTurn(landing, s), landing.front));
  return [x + drift[0] * die.radius, y + lift, z + drift[2] * die.radius];
}
