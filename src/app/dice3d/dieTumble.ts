import { edgeGrip, edgeTurn, smoothstep } from './dieLanding';
import type { DieAnim } from './dieMotion';
import { LANDED_AT, ROLL_START, travelLeft } from './dieTour';
import { qAxisAngle, qIdentity, qMul, qNormalize, qSlerp, vScale, type Quat, type Vec3 } from './vectorMath';

/** Work backwards from the rolled face so the last pose needs no correction. */
export function poseAt(die: DieAnim, s: number): Quat {
  if (die.landing && s >= LANDED_AT) return qMul(edgeTurn(die.landing, s), die.target);
  const { axisA, axisB, turnA, turnB, spinEase, rockAxis, rockAmount } = die.tour;
  // Add about one turn in flight. Zero slope at both ends preserves the
  // launch speed and hands the die back to the same rolling motion.
  const extra = 0.14 * (1 - smoothstep(s / ROLL_START));
  const grip = smoothstep((s - ROLL_START) / 0.27);
  const left = travelLeft(s);
  const edge = die.landing ? edgeGrip(die.landing, s) : 0;
  const unwind = die.landing ? smoothstep((s - ROLL_START) / 0.21) : 0.72 * grip;
  const back = -Math.pow(left, spinEase) * (1 - unwind) - extra;
  let q = qMul(qAxisAngle(axisB, turnB * back), die.target);
  q = qMul(qAxisAngle(axisA, turnA * back), q);

  if (grip > 0) {
    const { spanX, spanZ, ease, rollAxis } = die.tour;
    const distance = Math.hypot(spanX, spanZ) * Math.pow(left, ease);
    const turn = 2.4 * Math.tanh(distance / (2.4 * die.radius));
    q = qMul(qAxisAngle(rollAxis, -turn * grip * (1 - edge)), q);
    const u = (s - ROLL_START) / (1 - ROLL_START);
    const rock = rockAmount * Math.sin(3 * Math.PI * u) * Math.sin(Math.PI * u) ** 2;
    q = qMul(qAxisAngle(rockAxis, rock * (1 - edge)), q);
  }

  // The impacts, blended out with `1 − s` so none can move the arrival.
  if (s < 1) q = qMul(qSlerp(qIdentity(), die.wobble, (1 - s) * (1 - edge)), q);
  // Scale each turn before composing. Interpolating two finished poses
  // would reverse direction whenever their separation crossed half a turn.
  if (die.landing && edge > 0) q = qMul(qSlerp(qIdentity(), edgeTurn(die.landing, s), edge), q);
  return qNormalize(q);
}

/** How fast the pose turned between two frames, as a vector. */
export function angularVelocity(from: Quat, to: Quat, dt: number): Vec3 {
  if (dt <= 0) return [0, 0, 0];
  const d = qMul(to, { w: from.w, x: -from.x, y: -from.y, z: -from.z });
  const sin = Math.hypot(d.x, d.y, d.z);
  if (sin < 1e-9) return [0, 0, 0];
  // Remove the sign of `w`, or the axis flips every half turn and the blur flickers.
  const flip = d.w < 0 ? -1 : 1;
  const angle = 2 * Math.atan2(sin, Math.abs(d.w));
  return vScale([(d.x * flip) / sin, (d.y * flip) / sin, (d.z * flip) / sin], angle / dt);
}
