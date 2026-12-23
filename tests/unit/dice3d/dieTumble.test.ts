import { expect, it } from 'vitest';
import { beginRoll, makeDie, stepDie } from '../../../src/app/dice3d/dieMotion';
import { throwRandom } from '../../../src/app/dice3d/throwSeed';
import { qAngle } from '../../../src/app/dice3d/vectorMath';

it.each(['spin-2016', 'spin-3615', 'spin-813'])('turns the die over repeatedly during flight (%s)', (seed) => {
  for (const speed of [1, 2]) {
    const die = makeDie(throwRandom(seed, -1));
    beginRoll(die, die.q, 0, throwRandom(seed, 0), speed === 2 ? 3 : Infinity, speed);
    const rng = throwRandom(seed, 1000);
    // Summing small frame-to-frame angles counts rocking back and forth as spin.
    // Wait until the pose is close to a half turn away before counting it.
    let from = die.q;
    let turnovers = 0;
    while (die.t < die.tour.duration * 0.55) {
      stepDie(die, speed / 60, rng);
      if (qAngle(from, die.q) > Math.PI * 0.8) {
        turnovers++;
        from = die.q;
      }
    }
    expect(turnovers).toBeGreaterThanOrEqual(4);
  }
});
