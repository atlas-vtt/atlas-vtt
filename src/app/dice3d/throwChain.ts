/**
 * The order of a throw. The dice of a roll leave the hand together; a die
 * rolled because another exploded is thrown only when that die lies: an
 * explosion is something that happens, not something that was always there.
 */

import type { DiceCrit } from '../tools/diceCrit';
import type { DiePlan } from './diceScene';
import { landingFor, landingTiming, type LandingTiming } from './dieLanding';
import { beginRoll, startSpin, type DieAnim } from './dieMotion';
import type { Rng } from './dieTour';
import { separatePaths } from './throwPaths';
import { vDot, type Quat } from './vectorMath';

/** Dice leave one after another, as from one hand, not in chorus. */
const STAGGER = 0.075;
/** The beat between a die's burst and the throw of the die rolled for it. */
const CHAIN_PAUSE = 0.18;

/**
 * Launches every die of the plan towards its target. A die that follows an
 * explosion waits out the whole throw of the die before it, which is known
 * here already: a throw's length is planned at its launch, not found out.
 * `rngFor` gives each die its own randomness, by its place in the plan.
 */
export function beginThrow(
  anims: readonly DieAnim[],
  plan: readonly DiePlan[],
  targets: readonly Quat[],
  rngFor: (index: number) => Rng,
  maxWallHits = Infinity,
  speed = 1,
): void {
  const hand = plan.filter((die) => die.follows === undefined).length;
  const stagger = Math.min(STAGGER, 0.36 / Math.max(1, hand - 1));
  let thrownTogether = 0;
  const finishes: LandingTiming[] = [];
  anims.forEach((anim, i) => {
    const follows = plan[i]?.follows;
    const before = follows === undefined ? undefined : anims[follows];
    const timing = follows === undefined ? undefined : finishes[follows];
    const delay = before && timing
      ? before.delay + before.tour.duration * timing.end + CHAIN_PAUSE
      : thrownTogether * stagger;
    if (!before) thrownTogether += 1;
    const rng = rngFor(i);
    beginRoll(anim, targets[i] ?? anim.q, delay, rng, maxWallHits, speed);
    finishes.push(landingTiming(anim, speed, rng()));
  });
  separatePaths(anims, plan);
  anims.forEach((die, i) => {
    die.landing = landingFor(die, plan[i]!.sides, speed, finishes[i]!);
    // Only the final route tells us which way the tumble should unwind.
    // Opposing the rolling motion would stall the die and then reverse it.
    const { turnA, turnB, axisA, axisB, rollAxis } = die.tour;
    if (die.landing && turnA * vDot(axisA, rollAxis) + turnB * vDot(axisB, rollAxis) < 0) {
      die.tour.turnA = -turnA;
      die.tour.turnB = -turnB;
      startSpin(die);
    }
  });
}

/** How the die at `index` bursts when it lands: it exploded upwards, downwards, or not at all. */
export function burstOf(plan: readonly DiePlan[], index: number): DiceCrit {
  const next = plan[index + 1];
  if (next?.follows !== index) return null;
  return next.subtracts ? 'low' : 'high';
}
