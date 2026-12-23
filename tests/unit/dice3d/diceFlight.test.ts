import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Voice } from '../../../src/app/dice3d/audio/diceSamples';
import { rollEnd, rollStart } from '../../../src/app/dice3d/audio/diceFlight';

const { clock, voices, waiting } = vi.hoisted(() => ({
  clock: { currentTime: 0, ready: true },
  voices: [] as Array<Voice & { stop: ReturnType<typeof vi.fn> }>,
  waiting: [] as Array<() => void>,
}));

vi.mock('../../../src/app/dice3d/audio/diceSamples', () => ({
  POOLS: { cast: ['cast'], spin: ['spin'], scatter: ['scatter'] },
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

  it.each([0.75, 1.65, 3.2])('brings the end of the spin to the landing at %s seconds', (duration) => {
    clock.currentTime = 42;
    rollStart(duration);
    const spin = voices.find((layer) => layer.urls[0] === 'spin')!;
    expect(spin.when).toBeGreaterThanOrEqual(42);
    expect(spin.rate).toBeLessThan(1.4);
    expect(spin.when! + (1.48 - spin.offset!) / spin.rate).toBeCloseTo(42 + duration);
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
    expect(voices.map((layer) => layer.urls[0])).toEqual(['spin', 'scatter']);
    expect(voices[0]?.offset).toBeGreaterThan(0);
  });
});
