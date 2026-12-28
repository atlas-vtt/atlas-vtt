// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as dice from '@/app/dice3d/audio/diceSamples';
import { reverbMix } from '@/app/sound/engine/desiredSound';
import { SoundOutput } from '@/app/soundDirector/soundOutput';
import { EMPTY_TABLE_SOUND, enteringLayer } from '@/app/soundDirector/tableSound';
import { FakeOutputContext } from '../../helpers/soundDirectorRig';
import { emptyBytes } from '../../helpers/soundPlayerRig';

describe('the dice at a table with sound', () => {
  afterEach(() => vi.restoreAllMocks());

  it('are told the space of the table, never of a preview, and are let out of it when the output closes', () => {
    const told = vi.spyOn(dice, 'setDiceSpace');
    let now = 0;
    const output = new SoundOutput({
      createContext: () => new FakeOutputContext(),
      tableNow: () => now,
      resolve: () => Promise.resolve(emptyBytes),
      levels: () => ({ musicDb: 0, ambienceDb: 0, masterDb: 0 }),
      onSoundError: () => undefined,
      onLifecycle: () => undefined,
      wait: () => Promise.resolve(),
    });
    const rain = { ...enteringLayer({ key: 'rain', frames: 480_000, gainDb: 0 }, 0, 0, 1000), reverb: 0.5 };
    const sounding = { ...EMPTY_TABLE_SOUND, room: { id: 'cave' as const, fade: { at: 0, ms: 0 } }, layers: [rain] };
    output.ensureRunning();
    output.setPreview(sounding);
    now = 2000;
    output.tick();
    expect(told).toHaveBeenLastCalledWith(null);
    output.setState(sounding);
    expect(told).toHaveBeenLastCalledWith({ room: 'cave', wet: reverbMix(0.5).wet });
    output.close();
    expect(told).toHaveBeenLastCalledWith(null);
  });
});
