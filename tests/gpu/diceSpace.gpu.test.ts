import '../setup/obsidianDom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playDiceReveal } from '../../src/app/audio/diceRevealSound';
import { seededRandom } from '../../src/app/dice3d/atlasCell';
import { audio, prime, setDiceSpace, setDiceVolume } from '../../src/app/dice3d/audio/diceSamples';
import { disposeDiceSounds, reveal, rollEnd, rollStart } from '../../src/app/dice3d/audio/diceSounds';
import { resetAudioUnlock } from '../../src/app/sound/engine/audioUnlock';
import type { HeardSpace } from '../../src/app/sound/engine/heardSpace';

const RATE = 48000;
const LANDS_AT = 1.6;
/** What the soundboard's knob sends at half and all the way up (`reverbMix`). */
const HALF = Math.sqrt(0.125 / 1.125);
const FULL = Math.sqrt(2 / 3);

describe('dice in the space of the soundboard', () => {
  let context: OfflineAudioContext;

  const open = async (seconds: number): Promise<void> => {
    disposeDiceSounds();
    context = new OfflineAudioContext(2, seconds * RATE, RATE);
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(742));
    vi.stubGlobal('AudioContext', class {
      constructor() {
        return Object.assign(context, { resume: async () => {}, close: async () => {} });
      }
    });
    await prime(audio()!);
  };
  const at = (seconds: number, run: () => void): void => {
    void context.suspend(seconds).then(async () => {
      run();
      await OfflineAudioContext.prototype.resume.call(context);
    });
  };
  const levels = async (): Promise<(from: number, to: number) => number> => {
    const data = (await context.startRendering()).getChannelData(0);
    return (from, to) => {
      const part = data.subarray(from * RATE, to * RATE);
      return Math.sqrt(part.reduce((sum, value) => sum + value * value, 0) / part.length);
    };
  };
  const throwIn = async (space: HeardSpace | null, seconds = 4): Promise<(from: number, to: number) => number> => {
    setDiceSpace(space);
    await open(seconds);
    const roll = rollStart(LANDS_AT);
    at(LANDS_AT, () => {
      rollEnd(roll);
      reveal(null);
    });
    return levels();
  };

  beforeEach(() => setDiceSpace(null));
  afterEach(() => {
    setDiceSpace(null);
    disposeDiceSounds();
    resetAudioUnlock();
    setDiceVolume(1);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('leaves a landing dry without a space and lets it ring in one, longest in a cathedral', async () => {
    const dry = await throwIn(null);
    const room = await throwIn({ room: 'room', wet: HALF });
    const cathedral = await throwIn({ room: 'cathedral', wet: HALF });
    expect(dry(3, 3.4)).toBeLessThan(1e-6);
    expect(room(3, 3.4)).toBeLessThan(cathedral(3, 3.4) / 10);
    expect(cathedral(3, 3.4)).toBeGreaterThan(1e-4);
  });

  it('answers a landing audibly in a small room too, before its echo is gone', async () => {
    const dry = await throwIn(null);
    const landing = dry(LANDS_AT, LANDS_AT + 0.1);
    for (const room of ['room', 'hall'] as const) {
      const inside = await throwIn({ room, wet: HALF });
      expect(inside(LANDS_AT + 0.2, LANDS_AT + 0.3)).toBeGreaterThan(landing / 14);
      expect(inside(LANDS_AT + 0.2, LANDS_AT + 0.3)).toBeGreaterThan(dry(LANDS_AT + 0.2, LANDS_AT + 0.3) * 4);
    }
  });

  it.each(['room', 'hall', 'cave', 'cathedral'] as const)('keeps the die in front of a %s at any knob', async (room) => {
    const dry = await throwIn(null);
    for (const wet of [HALF, FULL]) {
      const inside = await throwIn({ room, wet });
      const landing = dry(LANDS_AT, LANDS_AT + 0.15);
      // The space moves the die away and never makes it louder, not over the whole ring either.
      expect(inside(LANDS_AT, LANDS_AT + 0.15)).toBeLessThan(landing);
      expect(inside(LANDS_AT, 4)).toBeLessThan(dry(LANDS_AT, 4) * 1.03);
      expect(inside(LANDS_AT, LANDS_AT + 0.15)).toBeGreaterThan(landing * 0.6);
      expect(inside(LANDS_AT + 1, LANDS_AT + 1.2)).toBeLessThan(landing / 12);
      expect(inside(0.5, 1.5)).toBeLessThan(dry(0.5, 1.5));
    }
  });

  it('rings less with every roll of a quick row', async () => {
    const tailAfter = async (rolls: number): Promise<number> => {
      setDiceSpace({ room: 'cathedral', wet: HALF });
      await open(rolls * 2 + 2);
      for (let i = 0; i < rolls; i++) {
        const land = (): void => {
          vi.spyOn(Math, 'random').mockImplementation(seededRandom(9));
          rollEnd();
          reveal('high');
        };
        if (i === 0) rollStart(1);
        else at(i * 2, () => rollStart(1));
        at(i * 2 + 1, land);
      }
      const level = await levels();
      const last = (rolls - 1) * 2 + 1;
      return level(last + 1.7, last + 2.5);
    };
    const once = await tailAfter(1);
    const fifth = await tailAfter(5);
    expect(fifth).toBeLessThan(once * 0.75);
    expect(fifth).toBeGreaterThan(once * 0.4);
  });

  it('follows the dice volume and carries a result card too', async () => {
    setDiceVolume(0);
    const mute = await throwIn({ room: 'cathedral', wet: FULL });
    expect(mute(0, 4)).toBe(0);
    setDiceSpace({ room: 'cathedral', wet: FULL });
    await open(3);
    await playDiceReveal('high', 0.7);
    expect((await levels())(2, 2.8)).toBeGreaterThan(1e-4);
  });

  it('lets a landing ring out when the board falls silent', async () => {
    setDiceSpace({ room: 'cathedral', wet: FULL });
    await open(4);
    reveal('high');
    at(1.2, () => setDiceSpace(null));
    const level = await levels();
    expect(level(1.5, 1.7)).toBeGreaterThan(1e-4);
    expect(level(1.5, 1.7)).toBeGreaterThan(level(3, 3.2));
  });
});
