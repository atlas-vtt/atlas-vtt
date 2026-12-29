import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Voice } from '../../../src/app/dice3d/audio/diceSamples';
import { rollEnd, rollStart } from '../../../src/app/dice3d/audio/diceFlight';

const { clock, voices, waiting } = vi.hoisted(() => ({
  clock: { currentTime: 0, ready: true },
  voices: [] as Array<Voice & { stop: ReturnType<typeof vi.fn> }>,
  waiting: [] as Array<() => void>,
}));

vi.mock('../../../src/app/dice3d/audio/diceSamples', () => ({
  POOLS: { cast: ['cast'], wheel: ['wheel'], spin: ['spin'] },
  audio: () => clock,
  rollInSpace: vi.fn(),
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

  it.each([0.75, 1.65, 3.2])('plays the launch, the wheel and one breath on a %s second throw', (duration) => {
    rollStart(duration);
    expect(voices.map((layer) => layer.urls)).toEqual([['cast'], ['wheel'], ['spin']]);
    const breath = voices[2]!;
    expect(breath.when! + breath.attack!).toBeCloseTo(duration);
    // The recording must not run out before the die lands.
    expect(breath.offset! + (duration - breath.when!) * breath.rate).toBeLessThan(1.68);
  });

  it.each([0.7, 1.65, 2.1, 3.2])('plays the end of the wheel recording against the landing of a %s second throw', (duration) => {
    rollStart(duration);
    const wheels = voices.filter((layer) => layer.urls[0] === 'wheel');
    expect(wheels).toHaveLength(1);
    const wheel = wheels[0]!;
    expect(wheel.when! + (2.4 - wheel.offset!) / wheel.rate).toBeCloseTo(duration);
    expect(wheel.when! + wheel.attack!).toBeLessThan(duration * 0.6);
    // Full at the release, then down all the way, and still heard at the landing.
    expect(wheel.fade!.from).toBeCloseTo(wheel.when! + wheel.attack!);
    const left = (wheel.fade!.to - duration) / (wheel.fade!.to - wheel.fade!.from);
    expect(left).toBeGreaterThan(0.2);
    expect(left).toBeLessThan(0.35);
    const launch = voices.find((layer) => layer.urls[0] === 'cast')!;
    if (duration < 2.4) expect(wheel.when).toBeLessThan(launch.fade!.from);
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
    rollStart(1.6);
    clock.currentTime = 0.6;
    waiting.forEach((play) => play());
    expect(voices.map((layer) => layer.urls)).toEqual([['wheel'], ['spin']]);
    const wheel = voices.find((layer) => layer.urls[0] === 'wheel');
    expect(wheel?.when).toBe(clock.currentTime);
    expect(wheel?.offset).toBeCloseTo(2.4 - wheel!.rate);
  });

  it('discards the entire throw if decoding finishes after contact', () => {
    clock.ready = false;
    rollStart(1.5);
    clock.currentTime = 1.6;
    waiting.forEach((play) => play());
    expect(voices).toHaveLength(0);
  });
});
