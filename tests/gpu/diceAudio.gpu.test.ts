import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playDiceReveal } from '../../src/app/audio/diceRevealSound';
import { audio, prime, setDiceVolume } from '../../src/app/dice3d/audio/diceSamples';
import { bank, bounce, disposeDiceSounds, rattle, reveal, rollEnd, rollStart } from '../../src/app/dice3d/audio/diceSounds';
import { seededRandom } from '../../src/app/dice3d/atlasCell';
import { resetAudioUnlock } from '../../src/app/sound/engine/audioUnlock';

const RATE = 48000;

function peak(buffer: AudioBuffer, channel: number, from = 0, to = buffer.duration): number {
  const samples = buffer.getChannelData(channel).subarray(from * RATE, to * RATE);
  return samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
}

describe('dice rendered through Web Audio', () => {
  let context: OfflineAudioContext;

  beforeEach(async () => {
    context = new OfflineAudioContext(2, 2 * RATE, RATE);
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

  it.each([0.75, 1.65])('sounds from launch to the last turn of a %s second throw', async (duration) => {
    rollStart(duration);
    const mix = await context.startRendering();
    for (const channel of [0, 1]) {
      expect(peak(mix, channel, 0, 0.1)).toBeGreaterThan(0.075);
      expect(peak(mix, channel, duration - 0.12, duration)).toBeGreaterThan(0.02);
      expect(peak(mix, channel)).toBeLessThan(1);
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
    expect(peak(mix, 0, 0, 0.3)).toBeGreaterThan(0.075);
    expect(peak(mix, 0, 0.37)).toBe(0);
    expect(peak(mix, 1, 0.37)).toBe(0);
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
