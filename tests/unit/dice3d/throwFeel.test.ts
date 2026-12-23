import { expect, it } from 'vitest';
import { DIE_BODIES, layoutDice } from '../../../src/app/dice3d/diceScene';
import { dieGeometry, lyingHeight, restingQuaternion, type DieSides } from '../../../src/app/dice3d/dieGeometry';
import { beginThrow } from '../../../src/app/dice3d/throwChain';
import { landingLight } from '../../../src/app/dice3d/throwLight';
import { throwRandom } from '../../../src/app/dice3d/throwSeed';
import { FLOOR_Y, LANDED_AT } from '../../../src/app/dice3d/dieTour';
import { makeDie, stepDie } from '../../../src/app/dice3d/dieMotion';
import { qAngle, qRotate, vDot } from '../../../src/app/dice3d/vectorMath';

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
    const die = launch('finish-4', sides, 1, speed)[0]!;
    const rng = throwRandom('finish-4', 1000);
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

it.each(DIE_BODIES)('d%i carries through contact, balances on the edge and returns without striking twice', (sides) => {
  for (const speed of [1, 2]) {
    const die = launch('finish-91', sides, 1, speed)[0]!;
    const rng = throwRandom('finish-91', 1000);
    const { rollAxis, duration } = die.tour;
    const direction = [-rollAxis[2], 0, rollAxis[0]] as const;
    const cue = duration * LANDED_AT;
    const dt = speed / 120;
    let approachSpeed = Infinity;
    while (die.t + dt < cue) {
      stepDie(die, dt, rng);
      if (die.t < 0.88 * duration) continue;
      const rate = Math.hypot(...die.w);
      expect(rate).toBeLessThan(approachSpeed);
      approachSpeed = rate;
    }
    stepDie(die, cue - die.t + 1e-8, rng);
    expect(die.impact?.kind).toBe('settle');
    expect(qAngle(die.q, die.target)).toBeLessThan(1e-6);
    const atContact = vDot(die.w, rollAxis);
    const landing = die.landing!;
    const pivot = qRotate({ ...die.target, w: -die.target.w }, landing.front);
    let peak = 0;
    let peakTime = 0;
    let previous = 0;
    let forward = 0;
    let returning = false;
    const angles: number[] = [];
    for (let frame = 1; frame <= 96 && die.phase !== 'rest'; frame++) {
      stepDie(die, dt, rng);
      expect(die.impact).toBeNull();
      const angle = qAngle(die.q, die.target);
      angles.push(angle);
      if (frame === 1) {
        expect(atContact).toBeGreaterThan(0.8);
        expect(vDot(die.w, rollAxis)).toBeGreaterThan(0.75 * atContact);
        expect(Math.hypot(...die.w)).toBeLessThan(1.05 * atContact);
      }
      const foot = qRotate(die.q, pivot);
      expect(die.p[0] + die.radius * foot[0]).toBeCloseTo(die.radius * landing.front[0], 5);
      expect(die.p[2] + die.radius * foot[2]).toBeCloseTo(die.radius * landing.front[2], 5);
      expect(die.p[1] + die.radius * foot[1]).toBeCloseTo(FLOOR_Y, 5);
      if (angle > peak) peakTime = frame / 120;
      expect(Math.abs(angle - previous)).toBeLessThan(2.1 * Math.sqrt(speed) / 120);
      if (returning) expect(angle).toBeLessThanOrEqual(previous + 1e-6);
      if (angle < peak - 1e-6) returning = true;
      previous = angle;
      peak = Math.max(peak, angle);
      forward = Math.max(forward, vDot(die.p, direction));
      const height = Math.min(...die.landing!.corners.flat().map((v) => qRotate(die.q, v)[1]));
      expect(die.p[1] + die.radius * height).toBeCloseTo(FLOOR_Y, 5);
    }
    const crest = angles.indexOf(peak);
    const shoulder = Math.round(0.05 * 120 / Math.sqrt(speed));
    expect(angles[crest - shoulder]).toBeGreaterThan(peak * 0.98);
    expect(angles[crest + shoulder]).toBeGreaterThan(peak * 0.98);
    expect(angles[Math.round(crest / 2)]).toBeGreaterThan(peak * 0.7);
    const descent = angles.slice(crest);
    const steps = descent.slice(1).map((angle, i) => descent[i]! - angle);
    const fastest = Math.max(...steps);
    expect(steps.length / 120).toBeGreaterThan(peakTime * 0.8);
    expect(descent[Math.round(steps.length * 0.2)]).toBeGreaterThan(peak * 0.95);
    expect((steps.indexOf(fastest) + 0.5) / steps.length).toBeGreaterThan(0.58);
    expect(steps.at(-1)).toBeLessThan(fastest * 0.35);
    expect(peakTime).toBeGreaterThan(speed === 1 ? 0.29 : 0.2);
    expect(peakTime).toBeLessThan(0.38);
    const edge = [-landing.axis[2], 0, landing.axis[0]] as const;
    const balance = Math.atan2(vDot(landing.front, edge), landing.height);
    expect(peak).toBeGreaterThan(0.24);
    expect(peak).toBeLessThan(balance);
    expect(forward).toBeGreaterThan(0.025);
    expect(die.phase).toBe('rest');
    expect(die.q).toEqual(die.target);
  }
});

it('varies the finish within a hand and lets a soft roll stop without a recoil', () => {
  const dice = launch('finish-10', 20, 3, 1);
  expect(dice.map((die) => die.landing?.finish)).toEqual(['roll', 'click', 'brake']);
  const die = dice[0]!;
  const rng = throwRandom('finish-10', 1000);
  const dt = die.tour.duration * LANDED_AT / 120;
  for (let i = 0; i < 119; i++) stepDie(die, dt, rng);
  expect(qAngle(die.q, die.target)).toBeLessThan(0.01);
  stepDie(die, dt + 1e-8, rng);
  expect(die.impact?.kind).toBe('settle');
  for (let i = 0; i < 15; i++) {
    stepDie(die, 1 / 120, rng);
    expect(qAngle(die.q, die.target)).toBeLessThan(1e-6);
    expect(die.impact).toBeNull();
  }
});

it.each(DIE_BODIES)('d%i follows its last bank without steering sideways or rolling backwards', (sides) => {
  for (const speed of [1, 2]) {
    for (const seed of ['finish-0', 'finish-4', 'finish-5']) {
      const die = launch(seed, sides, 1, speed)[0]!;
      const rng = throwRandom(seed, 1000);
      const { rollAxis, duration } = die.tour;
      let previousSpeed = Infinity;
      for (let frame = 1; frame < 95; frame++) {
        stepDie(die, duration / 100, rng);
        if (frame < 82) continue;
        expect(vDot(die.p, rollAxis)).toBeCloseTo(0, 6);
        expect(vDot(die.v, [-rollAxis[2], 0, rollAxis[0]])).toBeGreaterThan(0);
        expect(vDot(die.w, rollAxis)).toBeGreaterThan(0);
        if (die.landing!.finish === 'click') continue;
        const pace = Math.hypot(die.v[0], die.v[2]);
        expect(pace).toBeLessThan(previousSpeed);
        previousSpeed = pace;
      }
    }
  }
});
