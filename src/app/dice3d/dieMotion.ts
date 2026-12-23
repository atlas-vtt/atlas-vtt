/**
 * The billiard path returns to the die's own spot. The spin unwinds from
 * the rolled face in dieTumble.ts, so the final frame needs no correction.
 */

import { seatDie, type Landing } from './dieLanding';
import { qAxisAngle, qIdentity, qMul, qNormalize, qSlerp, vNormalize, type Quat, type Vec3 } from './vectorMath';
import { cellOf, damp, fold, LANDED_AT, planTour, randomAxis, restHeight, STAGE_X, STAGE_Z, travelLeft, TUMBLE_HEIGHT, wallSide } from './dieTour';
import { angularVelocity, poseAt } from './dieTumble';
import type { DieTour, Rng } from './dieTour';

/** `throw` runs its path, `rest` lies still. Nothing lies between. */
export type DiePhase = 'throw' | 'rest';

/** An impact of this frame, read by the caller for sound and sparks; `null` again next step. */
export interface DieImpact {
  /** The result, glint and sound share the instant the last edge falls. */
  kind: 'floor' | 'wall' | 'settle';
  /** 0 to 1: how hard it was. Volume, pitch and spark count depend on it. */
  strength: number;
  /** Where it sparked, in world coordinates. */
  at: Vec3;
  /** The normal of the surface that was hit; sparks fly that way. */
  normal: Vec3;
  /** A long frame can contain both contacts of a corner. */
  preceding?: DieImpact;
}

export interface DieAnim {
  phase: DiePhase;
  /** Centre position in world coordinates. */
  p: Vec3;
  v: Vec3;
  q: Quat;
  /** Angular velocity (axis × rad/s), **measured** from two frames; drives the motion blur. */
  w: Vec3;
  /** The die's spot: start and end of every throw. */
  home: readonly [number, number];
  radius: number;
  /** How high the centre lies above the table once the die lies on a face, as a share of the radius. */
  lie: number;
  /** Where the table holds the centre right now. */
  floor: number;
  /** Half the stage in world units: the walls stand here. */
  stage: readonly [number, number];
  /** Delay until launch, so several dice set off staggered. */
  delay: number;
  target: Quat;
  /** Elapsed time of the throw. */
  t: number;
  /** Seconds since coming to rest, for highlight and fade-out by the caller. */
  restFor: number;
  bounces: number;
  wallHits: number;
  impact: DieImpact | null;
  /** What the impacts left of the pose. Decays towards rest. */
  wobble: Quat;
  impulse: Quat;
  tour: DieTour;
  landing: Landing | null;
  /** The unfolded cell the die is in; a change means a wall lay exactly between. */
  cellX: number;
  cellZ: number;
}

const GRAVITY = 15;
/** How much momentum an impact returns. Stone on wood, not rubber. */
const RESTITUTION = 0.62;
/** Below this an impact is no hit, just resting. */
const BOUNCE_FLOOR = 0.3;
/** How fast an impact runs out of the pose. */
const WOBBLE_DECAY = 7;
export { LANDED_AT } from './dieTour';

/**
 * A die lying still and visible on its spot until `beginRoll` launches it.
 * `lie` is its body's height when lying on a face (`lyingHeight`).
 */
export function makeDie(
  rng: Rng,
  home: readonly [number, number] = [0, 0],
  radius = 0.92,
  stage: readonly [number, number] = [STAGE_X, STAGE_Z],
  lie = TUMBLE_HEIGHT,
): DieAnim {
  let q = qAxisAngle(randomAxis(rng), rng() * Math.PI * 2);
  q = qNormalize(qMul(qAxisAngle(randomAxis(rng), rng() * Math.PI), q));
  const floor = restHeight(radius, lie);
  return {
    phase: 'rest',
    landing: null,
    p: [home[0], floor, home[1]],
    v: [0, 0, 0],
    q,
    w: [0, 0, 0],
    home,
    radius,
    lie,
    floor,
    stage,
    delay: 0,
    target: q,
    t: 0,
    restFor: 0,
    bounces: 0,
    wallHits: 0,
    impact: null,
    wobble: qIdentity(),
    impulse: qIdentity(),
    tour: planTour(home, radius, stage, rng),
    cellX: 0,
    cellZ: 0,
  };
}

export function beginRoll(die: DieAnim, target: Quat, delay: number, rng: Rng, maxWallHits = Infinity, speed = 1): void {
  die.phase = 'throw';
  die.landing = null;
  die.floor = restHeight(die.radius);
  die.p = [die.home[0], die.floor + 0.02, die.home[1]];
  die.tour = planTour(die.home, die.radius, die.stage, rng, maxWallHits);
  // At double speed a full-strength spin can skip almost half a turn
  // between frames, making the same face appear to rock backwards.
  const turns = speed ** -0.7;
  die.tour.turnA *= turns;
  die.tour.turnB *= turns;
  die.cellX = cellOf(die.home[0], die.tour.wallX);
  die.cellZ = cellOf(die.home[1], die.tour.wallZ);
  die.v = [0, 2.9 + rng() * 1.0, 0];
  die.target = target;
  die.delay = delay;
  die.restFor = 0;
  die.bounces = 0;
  die.wallHits = 0;
  die.impact = null;
  die.wobble = qIdentity();
  die.impulse = qIdentity();
  die.t = 0;
  startSpin(die);
}

export function startSpin(die: DieAnim): void {
  die.q = poseAt(die, 0);
  // The spin of the first frame, so the motion blur does not lag a turn behind.
  const probe = 1 / 240 / die.tour.duration;
  die.w = angularVelocity(die.q, poseAt(die, probe), probe * die.tour.duration);
}

/** An impact knocks the pose. It decays, and `poseAt` blends it out by the end. */
function jolt(die: DieAnim, amount: number, axis: Vec3): void {
  die.impulse = qNormalize(qMul(qAxisAngle(axis, amount), die.impulse));
}

// The centre turns a radius inside the rim. Sparks and sound start at the skin.
function hitWall(
  die: DieAnim,
  normal: Vec3,
  wall: number,
  here: Vec3,
  s: number,
  vy: number,
): number {
  die.wallHits += 1;
  const { spanX, spanZ } = die.tour;
  const incidence = Math.abs(normal[0] * spanX + normal[2] * spanZ) / Math.hypot(spanX, spanZ);
  const punch = (1 - s) * (0.45 + 0.55 * incidence);
  // Catch the bevel along the rail. A glancing hit adds a little yaw.
  const shear = (normal[2] * die.v[0] - normal[0] * die.v[2]) / (Math.hypot(die.v[0], die.v[2]) || 1);
  jolt(die, 0.16 + punch * 0.36, vNormalize([normal[2], shear, -normal[0]]));
  const skinDistance = wall + die.radius;
  const at: Vec3 = [
    normal[0] !== 0 ? -normal[0] * skinDistance : here[0],
    here[1],
    normal[2] !== 0 ? -normal[2] * skinDistance : here[2],
  ];
  const hit: DieImpact = { kind: 'wall', strength: 0.35 + punch * 0.65, at, normal };
  if (die.impact?.kind === 'wall') hit.preceding = die.impact;
  die.impact = hit;
  // The bevel can lift a grounded die. A rim strike in mid-air must not
  // reverse a fall or hold a die aloft through successive wall hits.
  return s < 0.8 && here[1] <= die.floor + 1e-6 ? Math.max(vy, punch) : vy;
}

export function stepDie(die: DieAnim, dt: number, rng: Rng): void {
  die.impact = null;

  if (die.phase === 'rest') {
    die.restFor += dt;
    return;
  }

  if (die.delay > 0) {
    // Before its own launch the die lies still on its spot.
    const wait = Math.min(die.delay, dt);
    die.delay -= wait;
    dt -= wait;
  }
  if (dt === 0) return;

  die.t += dt;
  const { spanX, spanZ, wallX, wallZ, duration, ease } = die.tour;
  const end = die.landing?.end ?? 1;
  const s = Math.min(end, die.t / duration);

  // **The path.** A straight line on the unfolded table, folded into the zigzag.
  const tau = 1 - Math.pow(travelLeft(s), ease);
  const ux = die.home[0] + spanX * tau;
  const uz = die.home[1] + spanZ * tau;
  const x = fold(ux, wallX);
  const z = fold(uz, wallZ);

  const floor = restHeight(die.radius, die.lie + (TUMBLE_HEIGHT - die.lie) * damp(s));
  const height = Math.max(0, die.p[1] - die.floor);
  const grounded = height < 1e-6 && die.v[1] === 0;
  let vy = grounded ? 0 : die.v[1] - GRAVITY * dt;
  let y = grounded ? floor : floor + height + (die.v[1] + vy) * 0.5 * dt;
  die.floor = floor;
  if (y <= floor && vy < 0) {
    // **Resting is not an impact**, or every frame on the table would rattle.
    // Solve the time of contact within this frame. Using the end-of-frame
    // speed gives a bigger rebound on slow frames, especially on fast rolls.
    const impactSpeed = Math.sqrt(die.v[1] ** 2 + 2 * GRAVITY * height);
    const remaining = Math.max(0, dt - (die.v[1] + impactSpeed) / GRAVITY);
    y = floor;
    vy = impactSpeed > BOUNCE_FLOOR ? impactSpeed * RESTITUTION * damp((die.t - remaining) / duration) : 0;
    if (vy < 0.14 || vy < GRAVITY * remaining * 0.5) vy = 0;
    else {
      y += (vy - GRAVITY * remaining * 0.5) * remaining;
      vy -= GRAVITY * remaining;
    }
    if (impactSpeed > BOUNCE_FLOOR) {
      const hit = Math.min(1, impactSpeed / 4);
      jolt(die, hit * 0.25 * (1 - s), randomAxis(rng));
      die.bounces += 1;
      die.impact = { kind: 'floor', strength: hit, at: [x, floor, z], normal: [0, 1, 0] };
    }
  }

  // The crossing in unfolded space gives the exact point along the rim,
  // even when a fast throw has moved well past it by the next frame.
  const nextX = cellOf(ux, wallX);
  const nextZ = cellOf(uz, wallZ);
  if (nextX !== die.cellX) {
    const side = wallSide(die.cellX, nextX);
    const crossing = ((die.cellX + nextX) * wallX - die.home[0]) / spanX;
    const atZ = fold(die.home[1] + crossing * spanZ, wallZ);
    die.cellX = nextX;
    vy = hitWall(die, [-side, 0, 0], wallX, [x, y, atZ], s, vy);
  }
  if (nextZ !== die.cellZ) {
    const side = wallSide(die.cellZ, nextZ);
    const crossing = ((die.cellZ + nextZ) * wallZ - die.home[1]) / spanZ;
    const atX = fold(die.home[0] + crossing * spanX, wallX);
    die.cellZ = nextZ;
    vy = hitWall(die, [0, 0, -side], wallZ, [atX, y, z], s, vy);
  }

  // **The spin.** Read off, not summed up, and its speed measured from that.
  die.wobble = qSlerp(die.wobble, die.impulse, 1 - Math.exp(-32 * dt));
  die.impulse = qSlerp(die.impulse, qIdentity(), 1 - Math.exp(-WOBBLE_DECAY * dt));
  const previous = die.q;
  die.q = poseAt(die, s);
  die.w = angularVelocity(previous, die.q, dt);

  const p = seatDie(die, s, x, y, z);
  die.v = [(p[0] - die.p[0]) / dt, vy, (p[2] - die.p[2]) / dt];
  die.p = p;

  const landedAt = duration * LANDED_AT;
  if (die.t >= landedAt && die.t - dt < landedAt) {
    die.impact = { kind: 'settle', strength: 1, at: p, normal: [0, 1, 0] };
  }

  if (s >= end && vy === 0 && y <= floor + 1e-6) {
    die.phase = 'rest';
    die.q = die.target;
    die.p = [die.home[0], floor, die.home[1]];
    die.v = [0, 0, 0];
    die.w = [0, 0, 0];
    die.wobble = qIdentity();
    die.restFor = 0;
  }
}

/** Come to rest at once, for reduced motion. */
export function restImmediately(die: DieAnim, target: Quat): void {
  die.phase = 'rest';
  die.q = target;
  die.target = target;
  die.floor = restHeight(die.radius, die.lie);
  die.p = [die.home[0], die.floor, die.home[1]];
  die.v = [0, 0, 0];
  die.w = [0, 0, 0];
  die.wobble = qIdentity();
  die.delay = 0;
  die.restFor = 0;
  die.impact = null;
}
