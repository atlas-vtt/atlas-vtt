/**
 * The billiard path returns to the die's own spot. The spin unwinds from
 * the rolled face in dieTumble.ts, so the final frame needs no correction.
 */

import { qAxisAngle, qIdentity, qMul, qNormalize, qSlerp, type Quat, type Vec3 } from './vectorMath';
import { cellOf, damp, fold, planTour, randomAxis, restHeight, STAGE_X, STAGE_Z, TUMBLE_HEIGHT, wallSide } from './dieTour';
import { angularVelocity, poseAt } from './dieTumble';
import type { DieTour, Rng } from './dieTour';

/** `throw` runs its path, `rest` lies still. Nothing lies between. */
export type DiePhase = 'throw' | 'rest';

/** An impact of this frame, read by the caller for sound and sparks; `null` again next step. */
export interface DieImpact {
  /**
   * `settle` is not a hit but **the moment the throw stands**, reported a hair
   * before the clock runs out: the last tenth of a second moves invisibly, and
   * sparks tied to the clock would fall into a silence that is already over.
   */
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
  /** Where the table holds the centre right now (see `floorAt`). */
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
  tour: DieTour;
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
/** The share of the throw from which it counts as arrived, for sparks and sound. */
export const LANDED_AT = 0.95;

// A d4 lies far lower than it tumbles. Carry it down with the changing
// support height, including the last edge, without creating a false bounce.
function floorAt(die: DieAnim, s: number): number {
  const u = Math.max(0, Math.min(1, (s - 0.79) / (LANDED_AT - 0.79)));
  const lift = die.tour.rockAmount * 0.43 * Math.sin(Math.PI * u) ** 2;
  return restHeight(die.radius, die.lie + (TUMBLE_HEIGHT - die.lie) * damp(s) + lift);
}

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
    tour: planTour(home, radius, stage, rng),
    cellX: 0,
    cellZ: 0,
  };
}

export function beginRoll(die: DieAnim, target: Quat, delay: number, rng: Rng, maxWallHits = Infinity): void {
  die.phase = 'throw';
  die.floor = restHeight(die.radius);
  die.p = [die.home[0], die.floor + 0.02, die.home[1]];
  die.tour = planTour(die.home, die.radius, die.stage, rng, maxWallHits);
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
  die.t = 0;
  die.q = poseAt(die, 0);
  // The spin of the first frame, so the motion blur does not lag a turn behind.
  const probe = 1 / 240 / die.tour.duration;
  die.w = angularVelocity(die.q, poseAt(die, probe), probe * die.tour.duration);
}

/** An impact knocks the pose. It decays, and `poseAt` blends it out by the end. */
function jolt(die: DieAnim, amount: number, rng: Rng): void {
  die.wobble = qNormalize(qMul(qAxisAngle(randomAxis(rng), amount), die.wobble));
}

// The centre turns a radius inside the rim. Sparks and sound start at the skin.
function hitWall(
  die: DieAnim,
  normal: Vec3,
  wall: number,
  here: Vec3,
  s: number,
  vy: number,
  rng: Rng,
): number {
  die.wallHits += 1;
  const { spanX, spanZ } = die.tour;
  const incidence = Math.abs(normal[0] * spanX + normal[2] * spanZ) / Math.hypot(spanX, spanZ);
  const punch = (1 - s) * (0.45 + 0.55 * incidence);
  jolt(die, 0.12 + punch * 0.3, rng);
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
  const s = Math.min(1, die.t / duration);

  // **The path.** A straight line on the unfolded table, folded into the zigzag.
  // `tau(1) = 1` puts the last point on the spot, and its zero slope there
  // makes the die arrive without speed.
  const tau = 1 - Math.pow(1 - s, ease);
  const ux = die.home[0] + spanX * tau;
  const uz = die.home[1] + spanZ * tau;
  const x = fold(ux, wallX);
  const z = fold(uz, wallZ);

  const floor = floorAt(die, s);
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
      jolt(die, hit * 0.22 * (1 - s), rng);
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
    vy = hitWall(die, [-side, 0, 0], wallX, [x, y, atZ], s, vy, rng);
  }
  if (nextZ !== die.cellZ) {
    const side = wallSide(die.cellZ, nextZ);
    const crossing = ((die.cellZ + nextZ) * wallZ - die.home[1]) / spanZ;
    const atX = fold(die.home[0] + crossing * spanX, wallX);
    die.cellZ = nextZ;
    vy = hitWall(die, [0, 0, -side], wallZ, [atX, y, z], s, vy, rng);
  }

  // Velocity from the actual path, for trails and sound.
  if (dt > 0) die.v = [(x - die.p[0]) / dt, vy, (z - die.p[2]) / dt];
  die.p = [x, y, z];

  // **The spin.** Read off, not summed up, and its speed measured from that.
  die.wobble = qSlerp(die.wobble, qIdentity(), 1 - Math.exp(-WOBBLE_DECAY * dt));
  const previous = die.q;
  die.q = poseAt(die, s);
  die.w = angularVelocity(previous, die.q, dt);

  // The throw stands, reported a hair early so sparks and sound fall on the last visible motion.
  const landedAt = duration * LANDED_AT;
  if (die.t >= landedAt && die.t - dt < landedAt) {
    die.impact = { kind: 'settle', strength: 1, at: [x, floor, z], normal: [0, 1, 0] };
  }

  if (s >= 1 && vy === 0 && y <= floor + 1e-6) {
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
