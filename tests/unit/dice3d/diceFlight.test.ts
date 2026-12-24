import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Voice } from '../../../src/app/dice3d/audio/diceSamples';
import { makeDie } from '../../../src/app/dice3d/dieMotion';
import { seededRandom } from '../../../src/app/dice3d/atlasCell';
import { rollEnd, rollStart, trackRoll } from '../../../src/app/dice3d/audio/diceFlight';

const { clock, voices, waiting } = vi.hoisted(() => ({
  clock: { currentTime: 0, ready: true },
  voices: [] as Array<Voice & { stop: ReturnType<typeof vi.fn> }>,
  waiting: [] as Array<() => void>,
}));

vi.mock('../../../src/app/dice3d/audio/diceSamples', () => ({
  POOLS: { cast: ['cast'], turn: ['turn'], spin: ['spin'] },
  audio: () => clock,
  jitter: () => 1,
  whenReady: (play: () => void) => clock.ready ? play() : waiting.push(play),
  voice: (layer: Voice) => {
    const stop = vi.fn();
    voices.push({ ...layer, stop });
    return stop;
  },
}));

describe('dice in flight', () => {
  beforeEach(() => {
    rollEnd();
    voices.length = waiting.length = 0;
    clock.ready = true;
    clock.currentTime = 0;
  });

  it.each([
    [0.75, 0.15, 0.57],
    [1.65, 0.32, 1.254],
    [3.2, 0.32, 2.784],
  ])('leaves the wheel clear before the sweep on a %s second throw', (duration, delay, crest) => {
    clock.currentTime = 42;
    rollStart(duration);
    expect(voices[0]?.urls).toEqual(['cast']);
    const sweeps = voices.filter((layer) => layer.urls[0] === 'spin');
    expect(sweeps[0]?.when).toBeCloseTo(42 + delay);
    const spin = sweeps.at(-1)!;
    expect(spin.when! + spin.attack!).toBeCloseTo(42 + crest);
    expect(spin.rate).toBeGreaterThan(0.94);
    expect(spin.rate).toBeLessThan(1.06);
    expect(spin.when! + (1.68 - spin.offset!) / spin.rate).toBeCloseTo(42 + duration);
  });

  it.each([30, 60, 120])('clicks once per quarter turn at %i fps without shifting pitch', (fps) => {
    const roll = rollStart(3.2);
    const anim = makeDie(seededRandom(32));
    anim.phase = 'throw';
    anim.tour.duration = 3.2;
    anim.w = [0, 0, 10 * Math.PI];
    const advance = (speed: number): void => {
      for (let frame = 0; frame < fps; frame++) {
        clock.currentTime += 1 / fps;
        trackRoll(roll, [{ anim }], speed, 1 / fps);
      }
    };
    const clicks = (): number[] => voices.filter(v => v.urls[0] === 'turn').map(v => v.when!);
    advance(2);
    const fast = clicks();
    expect(fast).toHaveLength(40);
    expect(fast[0]).toBeLessThan(0.06);
    expect(fast[39]! - fast[0]!).toBeCloseTo(39 / 40);
    anim.w = [5 * Math.PI, 0, 0];
    advance(1);
    const slow = clicks().slice(fast.length);
    expect(slow).toHaveLength(10);
    expect(slow[9]! - slow[0]!).toBeCloseTo(0.9);
    const turns = voices.filter(v => v.urls[0] === 'turn');
    expect(new Set(turns.map(v => v.rate)).size).toBe(1);
    expect(turns.every(v => v.lowpass === undefined && v.highShelf === undefined)).toBe(true);
    anim.w = [0, 0, 0];
    advance(1);
    expect(clicks()).toHaveLength(50);
  });

  it('changes only the spacing when a faster throw crosses more edges', () => {
    const anim = makeDie(seededRandom(32));
    anim.phase = 'throw';
    anim.w = [0, 0, 10 * Math.PI];
    const render = (speed: number): Voice[] => {
      clock.currentTime = 0;
      voices.length = 0;
      const roll = rollStart(1.6);
      for (let frame = 1; frame <= 60; frame++) {
        clock.currentTime = frame / 60;
        trackRoll(roll, [{ anim }], speed, 1 / 60);
      }
      return voices.filter(v => v.urls[0] === 'turn');
    };
    const slow = render(1);
    const fast = render(2);
    expect(slow).toHaveLength(20);
    expect(fast).toHaveLength(40);
    slow.forEach((click, i) => {
      const sameTime = fast[2 * i + 1]!;
      expect(sameTime.when).toBeCloseTo(click.when!, 6);
      expect(sameTime.gain).toBeCloseTo(click.gain, 6);
      expect(sameTime.rate).toBe(click.rate);
    });
  });

  it('keeps one rhythm for a handful and ignores an older panel', () => {
    const anim = makeDie(seededRandom(2));
    anim.phase = 'throw';
    anim.w = [0, 20 * Math.PI, 0];
    const previous = rollStart(1.6);
    const roll = rollStart(1.6);
    clock.currentTime = 0.5;
    trackRoll(previous, [{ anim }], 1, 0.03);
    expect(voices.some(v => v.urls[0] === 'turn')).toBe(false);
    trackRoll(roll, [{ anim }, { anim }], 1, 0.03);
    expect(voices.filter(v => v.urls[0] === 'turn')).toHaveLength(1);
  });

  it('stops only the flight that belongs to the closing panel', () => {
    const first = rollStart();
    const previous = voices.splice(0);
    const second = rollStart();
    expect(previous.length).toBeGreaterThan(0);
    for (const layer of previous) expect(layer.stop).toHaveBeenCalledOnce();
    rollEnd(first);
    expect(voices.length).toBeGreaterThan(0);
    for (const layer of voices) expect(layer.stop).not.toHaveBeenCalled();
    rollEnd(second);
    for (const layer of voices) expect(layer.stop).toHaveBeenCalledOnce();
  });

  it('discards a skipped throw even if its samples are still decoding', () => {
    clock.ready = false;
    rollEnd(rollStart());
    waiting.forEach((play) => play());
    expect(voices).toHaveLength(0);
  });

  it('joins a throw already under way without replaying the launch', () => {
    clock.ready = false;
    const roll = rollStart(1.6);
    clock.currentTime = 0.6;
    waiting.forEach((play) => play());
    expect(voices[0]?.urls).toEqual(['spin']);
    expect(voices[0]?.offset).toBeGreaterThan(0);
    expect(voices).toHaveLength(1);
    const anim = makeDie(seededRandom(10));
    anim.phase = 'throw';
    anim.w = [0, 0, 50];
    trackRoll(roll, [{ anim }], 1, 0.04);
    expect(voices[1]?.urls).toEqual(['turn']);
    expect(voices[1]?.when).toBeGreaterThanOrEqual(clock.currentTime);
  });

  it('discards the entire throw if decoding finishes after contact', () => {
    clock.ready = false;
    rollStart(1.5);
    clock.currentTime = 1.6;
    waiting.forEach((play) => play());
    expect(voices).toHaveLength(0);
  });
});
