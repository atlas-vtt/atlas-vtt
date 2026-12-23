import type { DieAnim } from './dieMotion';
import { qAxisAngle, qIdentity, qMul, qNormalize, qSlerp, vScale, type Quat, type Vec3 } from './vectorMath';

/**
 * **The pose at time `s`**, written down, not summed up: the target, turned
 * back by `back = −(1−s)^spinEase`. At `s = 1` every factor above the target is
 * the identity, so exactly the target remains without anything turning it there.
 */
export function poseAt(die: DieAnim, s: number): Quat {
  const { axisA, axisB, turnA, turnB, spinEase, rockAxis, rockAmount } = die.tour;
  // During the run-out the remaining travel drives the last turn. Both
  // rotations go to zero at home, so no correction to the rolled face is needed.
  const blend = Math.min(1, Math.max(0, (s - 0.66) / 0.27));
  const grip = blend * blend * (3 - 2 * blend);
  const back = -Math.pow(1 - s, spinEase) * (1 - 0.72 * grip);
  let q = qMul(qAxisAngle(axisB, turnB * back), die.target);
  q = qMul(qAxisAngle(axisA, turnA * back), q);

  if (grip > 0) {
    const { spanX, spanZ, ease, rollAxis } = die.tour;
    const distance = Math.hypot(spanX, spanZ) * Math.pow(1 - s, ease);
    const turn = 2.4 * Math.tanh(distance / (2.4 * die.radius));
    q = qMul(qAxisAngle(rollAxis, -turn * grip), q);
    const u = (s - 0.66) / 0.34;
    const rock = rockAmount * Math.sin(3 * Math.PI * u) * Math.sin(Math.PI * u) ** 2;
    q = qMul(qAxisAngle(rockAxis, rock), q);
  }

  // The impacts, blended out with `1 − s` so none can move the arrival.
  if (s < 1) q = qMul(qSlerp(qIdentity(), die.wobble, 1 - s), q);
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
