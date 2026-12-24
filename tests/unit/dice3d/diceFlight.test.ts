import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Voice } from '../../../src/app/dice3d/audio/diceSamples';
import { rollEnd, rollStart } from '../../../src/app/dice3d/audio/diceFlight';

const { clock, voices, waiting } = vi.hoisted(() => ({
  clock: { currentTime: 0, ready: true },
  voices: [] as Array<Voice & { stop: ReturnType<typeof vi.fn> }>,
  waiting: [] as Array<() => void>,
}));

vi.mock('../../../src/app/dice3d/audio/diceSamples', () => ({
  POOLS: { cast: ['cast'], spin: ['spin'], facet: ['facet'] },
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
    expect(voices[0]?.urls).toEqual(['spin']);
    expect(voices[0]?.offset).toBeGreaterThan(0);
    const edges = voices.slice(1);
    expect(edges).toHaveLength(5);
    for (const edge of edges) {
      expect(edge.urls).toEqual(['facet']);
      expect(edge.when).toBeGreaterThan(1.3);
      expect(edge.when).toBeLessThan(1.6);
    }
    const gaps = edges.slice(1).map((edge, i) => edge.when! - edges[i]!.when!);
    expect(gaps.at(-1)).toBeGreaterThan(gaps[0]!);
  });

  it('discards the entire throw if decoding finishes after contact', () => {
    clock.ready = false;
    rollStart(1.5);
    clock.currentTime = 1.6;
    waiting.forEach((play) => play());
    expect(voices).toHaveLength(0);
  });
});
