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
import { LANDED_AT, makeDie } from '../../src/app/dice3d/dieMotion';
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

async function bandLevel(mix: AudioBuffer, type: BiquadFilterType, hz: number, q = 1): Promise<(from: number, to: number) => number> {
  const render = new OfflineAudioContext(2, mix.length, RATE);
  const source = render.createBufferSource();
  source.buffer = mix;
  const filter = render.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = hz;
  filter.Q.value = q;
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

  async function flight(duration: number, { cross = false, land = false } = {}): Promise<AudioBuffer> {
    const roll = rollStart(duration);
    const anim = makeDie(seededRandom(42));
    anim.phase = 'throw';
    anim.tour.duration = duration / LANDED_AT;
    const steps = Array.from({ length: Math.round(duration * 60) }, (_, i) => context.suspend((i + 1) / 60));
    const rendered = context.startRendering();
    for (const [i, step] of steps.entries()) {
      await step;
      anim.t = (i + 1) / 60;
      const side = cross ? (anim.t < 1 ? -1 : 1) : 0;
      anim.p = [side * anim.tour.wallX, 0, 0];
      anim.w = [0, cross ? (anim.t < 1 ? 16 : anim.t < 1.7 ? 8 : 0) * Math.PI : 44, 0];
      trackRoll(roll, [{ anim }], 1, 1 / 60);
      if (land && i === steps.length - 1) {
        rollEnd(roll);
        reveal(null);
      }
      await OfflineAudioContext.prototype.resume.call(context);
    }
    return rendered;
  }

  it.each([0.75, 1.65, 3.2])('opens with a soft snap and continuous spin on a %s second throw', async (duration) => {
    const mix = await flight(duration);
    const edge = await bandLevel(mix, 'highpass', 1150);
    const treble = await bandLevel(mix, 'highpass', 6000);
    const launch = mix.getChannelData(0);
    expect(treble(0.02, 0.067)).toBeLessThan(0.35 * rms(launch, 0.02, 0.067));
    expect(treble(0.08, 0.125)).toBeLessThan(0.28 * rms(launch, 0.08, 0.125));
    const snap = edge(0.02, 0.067);
    expect(snap).toBeGreaterThan(0.01);
    for (const from of [0.08, 0.16, 0.24]) {
      const turn = edge(from, from + 0.08);
      expect(turn).toBeGreaterThan(0.55 * snap);
      expect(turn).toBeLessThan(snap);
    }
    for (const channel of [0, 1]) {
      const data = mix.getChannelData(channel);
      expect(peak(mix, channel, 0, 0.1)).toBeLessThan(0.12);
      const middle = rms(data, duration * 0.4, duration * 0.6);
      expect(middle).toBeGreaterThan(0.01);
      expect(rms(data, duration - 0.12, duration)).toBeGreaterThan(1.3 * middle);
      expect(peak(mix, channel)).toBeLessThan(1);
    }
  });

  it.each([1.6, 3.2])('keeps the wheel audible through the sweep of a %s second throw', async (duration) => {
    const mix = await flight(duration);
    const wheel = await bandLevel(mix, 'highpass', 1800);
    const sweep = await bandLevel(mix, 'lowpass', 400);
    for (let from = 0.55; from < duration - 0.4; from += 0.15) {
      const turn = wheel(from, from + 0.15);
      expect(turn).toBeGreaterThan(0.0045);
      expect(turn).toBeGreaterThan(0.22 * sweep(from, from + 0.15));
    }
    expect(wheel(duration + 0.12, duration + 0.25)).toBeLessThan(0.0001);
  });

  it('spaces the audible clicks farther apart across the tray and stops them at zero spin', async () => {
    const mix = await flight(3.2, { cross: true });
    const edge = await bandLevel(mix, 'highpass', 4600);
    const clicks = (from: number, to: number): number => {
      let count = 0;
      for (let t = from; t < to; t += 0.002) {
        if (edge(t, t + 0.002) <= 0.003) continue;
        count++;
        t += 0.016;
      }
      return count;
    };
    expect(clicks(0.096, 0.346)).toBe(8);
    expect(clicks(0.48, 0.98)).toBe(16);
    expect(clicks(1.12, 1.62)).toBe(8);
    expect(clicks(1.8, 3.2)).toBe(0);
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

  it('keeps a steady spin level over rising bass until the landing', async () => {
    const mix = await flight(1.6, { land: true });
    const bass = await bandLevel(mix, 'lowpass', 140);
    const body = await bandLevel(mix, 'bandpass', 480);
    const edges = await bandLevel(mix, 'highpass', 3400);
    expect(bass(0, 0.17)).toBeLessThan(0.015);
    expect(bass(1.25, 1.55)).toBeGreaterThan(0.01);
    expect(bass(1.25, 1.55)).toBeLessThan(0.024);
    expect(body(1.05, 1.4)).toBeGreaterThan(0.014);
    const cruise = edges(0.35, 0.7);
    expect(edges(1.3, 1.6)).toBeGreaterThan(0.75 * cruise);
    expect(edges(1.3, 1.6)).toBeLessThan(1.15 * cruise);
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
    expect(rms(mix.getChannelData(0), 0.2, 0.33)).toBeGreaterThan(0.01);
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
