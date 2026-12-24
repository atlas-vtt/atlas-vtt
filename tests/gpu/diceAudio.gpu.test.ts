import '../setup/obsidianDom';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { throwStyle } from '../../src/app/dice3d/diceDisplay';
import { sceneFromRolls } from '../../src/app/dice3d/diceScene';
import { DiceStage } from '../../src/app/react/components/dice3d/DiceStage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playDiceReveal } from '../../src/app/audio/diceRevealSound';
import { audio, prime, setDiceVolume } from '../../src/app/dice3d/audio/diceSamples';
import { bank, bounce, disposeDiceSounds, rattle, resultSound, reveal, rollEnd, rollStart, trackRoll } from '../../src/app/dice3d/audio/diceSounds';
import { makeDie } from '../../src/app/dice3d/dieMotion';
import { seededRandom } from '../../src/app/dice3d/atlasCell';
import { resetAudioUnlock } from '../../src/app/sound/engine/audioUnlock';

vi.mock('../../src/app/dice3d/audio/diceSounds', { spy: true });

const RATE = 48000;

function peak(buffer: AudioBuffer, channel: number, from = 0, to = buffer.duration): number {
  const samples = buffer.getChannelData(channel).subarray(from * RATE, to * RATE);
  return samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
}

function rms(data: Float32Array, from: number, to: number): number {
  const samples = data.subarray(from * RATE, to * RATE);
  return Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
}

async function bandLevel(mix: AudioBuffer, type: BiquadFilterType, hz: number): Promise<(from: number, to: number) => number> {
  const render = new OfflineAudioContext(2, mix.length, RATE);
  const source = render.createBufferSource();
  source.buffer = mix;
  const filter = render.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = hz;
  source.connect(filter).connect(render.destination);
  source.start();
  const data = (await render.startRendering()).getChannelData(0);
  return (from, to) => rms(data, from, to);
}

describe('dice rendered through Web Audio', () => {
  let context: OfflineAudioContext;

  beforeEach(async () => {
    context = new OfflineAudioContext(2, 3.5 * RATE, RATE);
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(742));
    // The test advances the audio clock explicitly at each animation event.
    vi.stubGlobal('AudioContext', class {
      constructor() {
        return Object.assign(context, { resume: async () => {}, close: async () => {} });
      }
    });
    await prime(audio()!);
  });

  afterEach(() => {
    disposeDiceSounds();
    resetAudioUnlock();
    setDiceVolume(1);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([0.75, 1.65, 3.2])('opens with a snap that fades into the spin of a %s second throw', async (duration) => {
    rollStart(duration);
    const mix = await context.startRendering();
    const edge = await bandLevel(mix, 'highpass', 1150);
    const treble = await bandLevel(mix, 'highpass', 6000);
    const launch = mix.getChannelData(0);
    expect(treble(0.02, 0.067)).toBeLessThan(0.35 * rms(launch, 0.02, 0.067));
    expect(treble(0.08, 0.125)).toBeLessThan(0.36 * rms(launch, 0.08, 0.125));
    const snap = edge(0.02, 0.067);
    const shimmer = edge(0.08, 0.125);
    expect(snap).toBeGreaterThan(0.006);
    expect(snap).toBeGreaterThan(1.5 * shimmer);
    expect(edge(0.238, 0.283)).toBeGreaterThan(0.003);
    for (const channel of [0, 1]) {
      const data = mix.getChannelData(channel);
      expect(peak(mix, channel, 0, 0.1)).toBeLessThan(0.12);
      const middle = rms(data, duration * 0.4, duration * 0.6);
      expect(middle).toBeGreaterThan(0.007);
      expect(rms(data, duration - 0.12, duration)).toBeGreaterThan(1.3 * middle);
      expect(peak(mix, channel)).toBeLessThan(1);
    }
  });

  it.each([1.6, 2.1])('keeps the wheel audible through the sweep of a %s second throw', async (duration) => {
    rollStart(duration);
    const mix = await context.startRendering();
    const wheel = await bandLevel(mix, 'highpass', 1800);
    const sweep = await bandLevel(mix, 'lowpass', 400);
    for (let from = 0.55; from < duration - 0.4; from += 0.15) {
      const turn = wheel(from, from + 0.15);
      expect(turn).toBeGreaterThan(0.0045);
      expect(turn).toBeGreaterThan(0.22 * sweep(from, from + 0.15));
    }
    expect(wheel(duration + 0.12, duration + 0.25)).toBeLessThan(0.0001);
  });

  it.each([1.6, 2.1])('lets the wheel carry the opening of a %s second throw without a low whoosh', async (duration) => {
    rollStart(duration);
    const mix = await context.startRendering();
    const low = await bandLevel(mix, 'lowpass', 250);
    const wheel = await bandLevel(mix, 'highpass', 1000);
    expect(low(0, 0.24)).toBeLessThan(0.012);
    for (let from = 0.3; from < 0.7; from += 0.1) {
      expect(low(from, from + 0.1)).toBeLessThan(0.006);
      expect(wheel(from, from + 0.1)).toBeGreaterThan(1.2 * low(from, from + 0.1));
    }
  });

  it('purrs on a soft bed, rings, then opens into separate edges', async () => {
    rollStart(2);
    const mix = await context.startRendering();
    const wheel = await bandLevel(mix, 'highpass', 5000);
    const ring = await bandLevel(mix, 'bandpass', 1060);
    const slices = (from: number, to: number): number[] => {
      const levels: number[] = [];
      for (let at = from; at < to; at += 0.004) levels.push(wheel(at, at + 0.004));
      return levels.sort((a, b) => a - b);
    };
    const at = (levels: number[], share: number): number => levels[Math.floor(levels.length * share)]!;
    const purr = slices(0.5, 1);
    const edges = slices(1.4, 1.95);
    // Dry clicks on silence sound like a rattle, however fast they come.
    for (const levels of [purr, edges]) expect(at(levels, 0.1)).toBeGreaterThan(0.2 * at(levels, 0.9));
    expect(at(edges, 0.5)).toBeGreaterThan(1.3 * at(purr, 0.5));
    expect(ring(0.6, 1.05) / at(purr, 0.5)).toBeGreaterThan(1.6 * ring(1.6, 1.95) / at(edges, 0.5));
  });

  it.each([1.6, 2.1])('keeps the edges of the wheel rounded under its body on a %s second throw', async (duration) => {
    rollStart(duration);
    const mix = await context.startRendering();
    const air = await bandLevel(mix, 'highpass', 5000);
    const body = await bandLevel(mix, 'bandpass', 1000);
    for (let from = 0.3; from < duration - 0.3; from += 0.25) {
      expect(air(from, from + 0.25)).toBeLessThan(0.65 * body(from, from + 0.25));
    }
  });

  it('keeps the wheel running as the die crosses the tray and stops turning', async () => {
    const roll = rollStart(3.2);
    const anim = makeDie(seededRandom(42));
    anim.phase = 'throw';
    anim.p = [-anim.tour.wallX, 0, 0];
    anim.w = [0, 36, 0];
    trackRoll(roll, [{ anim }]);
    const crossing = context.suspend(1);
    const stopped = context.suspend(1.6);
    const rendered = context.startRendering();
    await crossing;
    anim.p = [anim.tour.wallX, 0, 0];
    anim.w = [0, 0, 19];
    trackRoll(roll, [{ anim }]);
    await OfflineAudioContext.prototype.resume.call(context);
    await stopped;
    anim.w = [0, 0, 0];
    trackRoll(roll, [{ anim }]);
    await OfflineAudioContext.prototype.resume.call(context);
    const mix = await rendered;
    const wheel = await bandLevel(mix, 'highpass', 1800);
    for (let from = 1.65; from < 2.8; from += 0.15) {
      expect(wheel(from, from + 0.15)).toBeGreaterThan(0.0045);
    }
    const left = mix.getChannelData(0);
    const right = mix.getChannelData(1);
    expect(rms(left, 0.65, 0.96)).toBeGreaterThan(rms(right, 0.65, 0.96));
    expect(rms(right, 1.2, 1.5)).toBeGreaterThan(rms(left, 1.2, 1.5));
  });

  it('keeps the launch restrained once the compressor has warmed up', async () => {
    rollStart(0.75);
    const next = context.suspend(1);
    const rendered = context.startRendering();
    await next;
    rollStart(0.75);
    await OfflineAudioContext.prototype.resume.call(context);
    const mix = await rendered;
    const bass = await bandLevel(mix, 'lowpass', 140);
    expect(bass(1, 1.17)).toBeLessThan(0.022);
    for (const channel of [0, 1]) {
      expect(peak(mix, channel, 1, 1.1)).toBeGreaterThan(0.07);
      expect(peak(mix, channel, 1, 1.1)).toBeLessThan(0.21);
    }
  });

  it('keeps the wheel and rising edges clear over light bass', async () => {
    const roll = rollStart(1.6);
    const resume = OfflineAudioContext.prototype.resume.bind(context);
    const landed = context.suspend(1.6);
    const rendered = context.startRendering();
    await landed;
    rollEnd(roll);
    reveal(null);
    await resume();
    const mix = await rendered;
    const bass = await bandLevel(mix, 'lowpass', 140);
    const body = await bandLevel(mix, 'bandpass', 480);
    const edges = await bandLevel(mix, 'highpass', 3400);
    expect(bass(0, 0.17)).toBeLessThan(0.015);
    expect(bass(1.25, 1.55)).toBeGreaterThan(0.01);
    expect(bass(1.25, 1.55)).toBeLessThan(0.024);
    expect(body(1.05, 1.4)).toBeGreaterThan(0.014);
    expect(edges(1.3, 1.6)).toBeGreaterThan(1.3 * edges(0.35, 0.7));
    expect(edges(1.6, 1.66)).toBeGreaterThan(3 * edges(1.7, 1.85));
    expect(bass(1.6, 1.66)).toBeLessThan(0.035);
    expect(bass(1.8, 2)).toBeLessThan(0.002);
    expect(peak(mix, 0)).toBeLessThan(1);
  });

  it.each([null, 'low'] as const)('leaves room for the next throw after a %s result', async (crit) => {
    resultSound(crit, 0.1);
    resultSound(crit, 0.5);
    const mix = await context.startRendering();
    for (const channel of [0, 1]) {
      const data = mix.getChannelData(channel);
      for (const at of [0.1, 0.5]) {
        expect(rms(data, at, at + 0.05)).toBeGreaterThan(0.02);
        expect(rms(data, at + 0.22, at + 0.38)).toBeLessThan(0.002);
      }
    }
  });

  it('gives only the last die the result sound, in place of its rattle', async () => {
    const scene = sceneFromRolls([{ die: 'd20', value: 4, max: 20 }, { die: 'd20', value: 20, max: 20 }])!;
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    vi.clearAllMocks();
    try {
      const settled = new Promise<void>((onSettled) => {
        flushSync(() => root.render(React.createElement(DiceStage, {
          scene, crit: 'high', muted: false, style: throwStyle('fast'), frame: null, seed: 'pair', label: 'Roll', onSettled,
        })));
      });
      await settled;
      expect(rattle).toHaveBeenCalledOnce();
      expect(reveal).toHaveBeenCalledExactlyOnceWith('high');
      expect(rattle).toHaveBeenCalledBefore(reveal);
    } finally {
      root.unmount();
      host.remove();
    }
  });

  it('fades a skipped throw and cancels even the layers scheduled for later', async () => {
    const roll = rollStart(1.7);
    const resume = OfflineAudioContext.prototype.resume.bind(context);
    const skipped = context.suspend(0.34);
    const rendered = context.startRendering();
    await skipped;
    rollEnd(roll);
    await resume();
    const mix = await rendered;
    expect(rms(mix.getChannelData(0), 0.2, 0.33)).toBeGreaterThan(0.005);
    expect(peak(mix, 0, 0.37)).toBe(0);
    expect(peak(mix, 1, 0.37)).toBe(0);
  });

  it('keeps the short rim knock audible on the side the die struck', async () => {
    const resume = OfflineAudioContext.prototype.resume.bind(context);
    const contact = context.suspend(0.16);
    const rendered = context.startRendering();
    await contact;
    bank(0.85, -1);
    await resume();
    const mix = await rendered;
    const wood = await bandLevel(mix, 'highpass', 350);
    expect(peak(mix, 0, 0.16, 0.21)).toBeGreaterThan(0.11);
    expect(peak(mix, 0)).toBeGreaterThan(2 * peak(mix, 1));
    expect(wood(0.16, 0.21)).toBeGreaterThan(0.01);
    expect(peak(mix, 0, 0.28)).toBeLessThan(0.001);
  });

  it('varies the note on impact without a second strike, even if the random draw repeats', async () => {
    vi.mocked(Math.random).mockReturnValue(0.35);
    resultSound(null, 0.1);
    resultSound(null, 1.6);
    const data = (await context.startRendering()).getChannelData(0);
    const difference = (from: number, to: number): number =>
      data.subarray(from * RATE, to * RATE).reduce((max, value, i) =>
        Math.max(max, Math.abs(value - data[Math.round((1.5 + from) * RATE) + i]!)), 0);
    // The identical snap cancels, leaving only the two different notes.
    const impact = difference(0.1, 0.14);
    expect(impact).toBeGreaterThan(0.04);
    expect(difference(0.18, 0.28)).toBeLessThan(impact * 0.2);
  });

  it('pans a bounce and keeps a whole handful striking together below clipping', async () => {
    for (let i = 0; i < 20; i++) bounce(1, -1);
    const mix = await context.startRendering();
    expect(peak(mix, 0)).toBeGreaterThan(0.02);
    expect(peak(mix, 0)).toBeGreaterThan(peak(mix, 1));
    expect(peak(mix, 0)).toBeLessThan(0.3);
  });

  it('keeps a muted roll silent through impacts and a critical reveal', async () => {
    setDiceVolume(0);
    rollStart();
    bank(1, 1);
    rattle();
    reveal('high');
    const mix = await context.startRendering();
    expect(peak(mix, 0)).toBe(0);
    expect(peak(mix, 1)).toBe(0);
  });

  it('keeps the card mix independent of the animated roll volume', async () => {
    setDiceVolume(0);
    await playDiceReveal('high', 0.5);
    const mix = await context.startRendering();
    expect(peak(mix, 0, 0, 0.2)).toBeGreaterThan(0.03);
    expect(peak(mix, 0, 0.31, 0.45)).toBeGreaterThan(0.075);
    expect(peak(mix, 0, 0.9)).toBeGreaterThan(0.001);
    expect(peak(mix, 0)).toBeLessThan(0.5);
  });
});
