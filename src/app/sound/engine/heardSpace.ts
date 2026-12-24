import type { RoomId } from '../soundTypes';
import type { DesiredSound, VoiceChannel } from './desiredSound';
import type { LocalLevels } from './mixerGraph';

/** The space a listener hears the table's sound in, for what else should sound as if it were there. */
export interface HeardSpace {
  room: RoomId;
  /** What the wettest voice sends to the room, linear, above 0. */
  wet: number;
}

/**
 * Null where nothing the listener hears rings: no reverb, all of it muted, or the table silenced. The
 * wettest voice decides, so a dry song over a drip in a cave leaves the cave a cave. Fades count, so the
 * space comes and goes with the mood that brings it.
 */
export function heardSpace(sound: DesiredSound, levels?: LocalLevels): HeardSpace | null {
  const heard = (channel: VoiceChannel): boolean =>
    !levels || (levels.masterDb > -Infinity && (channel === 'music' ? levels.musicDb : levels.ambienceDb) > -Infinity);
  let wet = 0;
  for (const voice of sound.voices) {
    if (voice.level > 0 && voice.startsInMs === 0 && heard(voice.channel)) wet = Math.max(wet, voice.send * voice.fadeGain);
  }
  wet *= sound.silence.gain;
  return wet > 0 ? { room: sound.room.id, wet } : null;
}
