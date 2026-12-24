import { describe, expect, it } from 'vitest';
import { beginRoll, makeDie, stepDie } from '../../../src/app/dice3d/dieMotion';
import { qIdentity } from '../../../src/app/dice3d/vectorMath';

/** Same seed, same throw. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Throws one die to rest and counts the walls it hit. */
function wallHits(seed: number, maxWallHits?: number): number {
  const rng = lcg(seed);
  const die = makeDie(rng);
  beginRoll(die, qIdentity(), 0, rng, maxWallHits);
  for (let frame = 0; frame < 600 && die.phase !== 'rest'; frame++) stepDie(die, 1 / 60, rng);
  expect(die.phase).toBe('rest');
  return die.wallHits;
}

describe('wall hits', () => {
  it('reports both rails and the exact positions of a corner on a long frame', () => {
    const rng = lcg(57);
    const die = makeDie(rng, [0, 0], 0.5, [2.5, 2.5]);
    beginRoll(die, qIdentity(), 0, rng);
    Object.assign(die.tour, { spanX: 8, spanZ: -8, ease: 1, duration: 1.6 });
    for (let frame = 0; frame < 6; frame++) stepDie(die, 0.075, rng);
    const hit = die.impact!;
    expect(hit.kind).toBe('wall');
    expect(hit.preceding?.kind).toBe('wall');
    expect(hit.at[0]).toBeCloseTo(2);
    expect(hit.at[2]).toBeCloseTo(-2.5);
    expect(hit.preceding!.at[0]).toBeCloseTo(2.5);
    expect(hit.preceding!.at[2]).toBeCloseTo(-2);
    stepDie(die, 0.01, rng);
    expect(die.impact?.kind).not.toBe('wall');
  });

  it('keeps the first rebound and launch delay consistent across frame rates', () => {
    const sample = (fps: number): number[] => {
      const rng = lcg(21);
      const die = makeDie(rng);
      beginRoll(die, qIdentity(), 0.075, rng);
      for (let i = 0; i < fps * 0.6; i++) stepDie(die, 1 / fps, rng);
      expect(die.bounces).toBe(1);
      return [...die.p, die.v[1]];
    };
    const fine = sample(120);
    const coarse = sample(30);
    coarse.forEach((v, i) => expect(v).toBeCloseTo(fine[i]!, 5));
  });

  it('stay within the cap of a fast throw', () => {
    for (let seed = 1; seed <= 200; seed++) expect(wallHits(seed, 3)).toBeLessThanOrEqual(3);
  });

  it('are not capped on a normal throw', () => {
    const hits = Array.from({ length: 200 }, (_, i) => wallHits(i + 1));
    expect(Math.max(...hits)).toBeGreaterThan(3);
  });
});
