import { describe, expect, it } from 'vitest';
import type { LayerPlay, SoundRoom, TableSound } from '@/app/sound/soundTypes';
import { desiredSound, reverbMix } from '@/app/sound/engine/desiredSound';
import { heardSpace, type HeardSpace } from '@/app/sound/engine/heardSpace';
import type { LocalLevels } from '@/app/sound/engine/mixerGraph';
import { EMPTY_TABLE_SOUND } from '@/app/soundDirector/tableSound';

const cathedral: SoundRoom = { id: 'cathedral', fade: { at: 0, ms: 0 } };
const drip = (key: string, extra: Partial<LayerPlay> = {}): LayerPlay => ({ sound: { key, frames: 480_000, gainDb: 0 }, startAt: 0, gainDb: 0, fade: { at: 0, ms: 0 }, ...extra });
const heard = (state: Partial<TableSound>, at = 5000, levels?: LocalLevels): HeardSpace | null =>
  heardSpace(desiredSound({ ...EMPTY_TABLE_SOUND, room: cathedral, ...state }, at), levels);

describe('the space a table is heard in', () => {
  it('is none while nothing carries reverb, whatever room is chosen', () => {
    expect(heard({})).toBeNull();
    expect(heard({ layers: [drip('rain')] })).toBeNull();
  });

  it('is the chosen room, as wet as the wettest sound', () => {
    expect(heard({ layers: [drip('rain'), drip('bells', { reverb: 0.5 }), drip('fire', { reverb: 0.2 })] })).toEqual({ room: 'cathedral', wet: reverbMix(0.5).wet });
    expect(heard({ room: undefined, layers: [drip('rain', { reverb: 0.5 })] })?.room).toBe('room');
  });

  it('goes with a silenced table, a muted sound and a listener who turned it off', () => {
    const layers = [drip('rain', { reverb: 0.5 })];
    const off = { musicDb: 0, ambienceDb: 0, masterDb: 0 };
    expect(heard({ layers, silenced: true })).toBeNull();
    expect(heard({ layers: [drip('rain', { reverb: 0.5, muted: true })] })).toBeNull();
    expect(heard({ layers }, 5000, { ...off, ambienceDb: -Infinity })).toBeNull();
    expect(heard({ layers }, 5000, { ...off, masterDb: -Infinity })).toBeNull();
    expect(heard({ layers }, 5000, { ...off, musicDb: -Infinity })).not.toBeNull();
  });

  it('comes in with the sound that brings it', () => {
    const layers = [drip('rain', { reverb: 0.5, startAt: 1000, fade: { at: 1000, ms: 4000 } })];
    expect(heard({ layers }, 500)).toBeNull();
    const early = heard({ layers }, 2000)?.wet ?? 0;
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(heard({ layers }, 6000)?.wet ?? 0);
  });
});
