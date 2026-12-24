import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Voice } from '../../../src/app/dice3d/audio/diceSamples';
import { rollEnd, rollStart } from '../../../src/app/dice3d/audio/diceFlight';

const { clock, voices, waiting } = vi.hoisted(() => ({
  clock: { currentTime: 0, ready: true },
  voices: [] as Array<Voice & { stop: ReturnType<typeof vi.fn> }>,
  waiting: [] as Array<() => void>,
}));

vi.mock('../../../src/app/dice3d/audio/diceSamples', () => ({
  POOLS: { cast: ['cast'], wheel: ['wheel'], spin: ['spin'], facet: ['facet'] },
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

  it('crossfades one wheel into every throw long enough to hold it', () => {
    rollStart(0.6);
    expect(voices.some((layer) => layer.loop)).toBe(false);
    rollStart(0.75);
    const quick = voices.splice(0).filter((layer) => layer.loop);
    expect(quick).toHaveLength(1);
    rollStart(3.2);
    const loops = voices.filter((layer) => layer.loop);
    expect(loops).toHaveLength(1);
    const wheel = loops[0]!;
    expect(wheel.urls).toEqual(['wheel']);
    expect(wheel.rate).toBe(voices.filter(v => v.urls[0] === 'spin').at(-1)!.rate);
    expect(wheel.gain).toBeGreaterThan(quick[0]!.gain);
    const launch = voices.find((layer) => layer.urls[0] === 'cast')!;
    expect(wheel.when! + wheel.attack!).toBeLessThan(launch.fade!.to);
    expect(wheel.fade!.from).toBeGreaterThan(2.6);
    expect(wheel.fade!.to).toBeLessThan(3.1);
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
    const wheel = voices.find((layer) => layer.loop);
    expect(wheel?.when).toBe(clock.currentTime);
    expect(wheel?.fade?.to).toBeCloseTo(1.46);
    const edges = voices.filter((layer) => layer.urls[0] === 'facet');
    expect(edges).toHaveLength(5);
    for (const edge of edges) {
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
