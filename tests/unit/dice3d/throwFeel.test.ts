import { expect, it } from 'vitest';
import { DIE_BODIES, layoutDice } from '../../../src/app/dice3d/diceScene';
import { dieGeometry, lyingHeight, restingQuaternion, type DieSides } from '../../../src/app/dice3d/dieGeometry';
import { beginThrow } from '../../../src/app/dice3d/throwChain';
import { landingLight } from '../../../src/app/dice3d/throwLight';
import { throwRandom } from '../../../src/app/dice3d/throwSeed';
import { FLOOR_Y, LANDED_AT } from '../../../src/app/dice3d/dieTour';
import { makeDie, stepDie } from '../../../src/app/dice3d/dieMotion';
import { qAngle, qRotate } from '../../../src/app/dice3d/vectorMath';

function launch(seed: string, sides: DieSides, count: number, speed: number) {
  const { offsets, radius } = layoutDice(count);
  const geometry = dieGeometry(sides);
  const dice = offsets.map((home, i) =>
    makeDie(throwRandom(seed, -i - 1), home, radius, [2.6, 2.1], lyingHeight(geometry)));
  const plan = dice.map(() => ({ sides, role: 'plain' as const }));
  const targets = dice.map((_, i) => restingQuaternion(geometry, i % sides, 0.21));
  beginThrow(dice, plan, targets, (i) => throwRandom(seed, i), speed === 2 ? 3 : Infinity, speed);
  return dice;
}

it.each(DIE_BODIES)('d%i rolls on its bevel and tips onto its face on the result cue', (sides) => {
  for (const speed of [1, 2]) {
    const die = launch('edge', sides, 1, speed)[0]!;
    const rng = throwRandom('edge', 1000);
    const elapsed = die.tour.duration * LANDED_AT;
    const vertices = die.landing!.corners.flat();
    let lowest = Infinity;
    let largestStep = 0;
    for (let i = 1; i < 120; i++) {
      const previous = die.q;
      stepDie(die, elapsed / 120, rng);
      if (i < 94) continue;
      for (const v of vertices) lowest = Math.min(lowest, die.p[1] + die.radius * qRotate(die.q, v)[1]);
      largestStep = Math.max(largestStep, qAngle(previous, die.q));
    }
    expect(lowest).toBeCloseTo(FLOOR_Y, 5);
    expect(largestStep).toBeLessThan(0.55);
    expect(qAngle(die.q, die.target)).toBeGreaterThan(0.045);
    expect(landingLight([{ anim: die }], speed)).toBe(0);
    stepDie(die, elapsed / 120 + 1e-8, rng);
    expect(die.impact?.kind).toBe('settle');
    expect(landingLight([{ anim: die }], speed)).toBeGreaterThan(0);
    expect(qAngle(die.q, die.target)).toBeLessThan(0.001);
    for (let i = 0; i < 40; i++) {
      stepDie(die, speed / 60, rng);
      expect(die.impact).toBeNull();
      expect(qAngle(die.q, die.target)).toBeLessThan(0.025);
      expect(Math.hypot(die.p[0], die.p[2])).toBeLessThan(0.023);
    }
    expect(landingLight([{ anim: die }], speed)).toBe(1);
  }
});

it.each([1, 2])('keeps both dice distinguishable through a paired throw at %ix', (speed) => {
  let obscured = 0;
  let frames = 0;
  for (let i = 0; i < 40; i++) {
    const seed = 'pair-' + i;
    const dice = launch(seed, 20, 2, speed);
    const rngs = dice.map((_, j) => throwRandom(seed, 1000 + j));
    for (let j = 0; j < 130 && dice.some((d) => d.phase === 'throw'); j++) {
      dice.forEach((die, k) => stepDie(die, speed / 60, rngs[k]!));
      const a = dice[0]!;
      const b = dice[1]!;
      if (Math.hypot(a.p[0] - b.p[0], a.p[2] - b.p[2]) < a.radius + 0.4 * b.radius) obscured++;
      frames++;
    }
  }
  expect(obscured / frames).toBeLessThan(0.09);
});
