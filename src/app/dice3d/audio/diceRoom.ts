import type { SoundNode } from '../../sound/engine/audioNodes';
import type { HeardSpace } from '../../sound/engine/heardSpace';
import { GainTrack } from '../../sound/engine/gainTrack';
import { RoomReverb } from '../../sound/engine/roomReverb';
import { SoundClockMap } from '../../sound/engine/soundClockMap';
import { DEFAULT_ROOM, type RoomId } from '../../sound/soundTypes';

/**
 * `send`: what a landing sends where the soundboard's knob is all the way up. A small room answers within
 * the hit, which covers it unless it is strong; a cathedral is still there once the die lies still.
 * `power`: what a send of 1 adds to the power of a landing, measured, and a little more, as what rings on
 * seems louder.
 */
const SPACES: Readonly<Record<RoomId, { send: number; power: number }>> = {
  room: { send: 1.25, power: 1.7 },
  hall: { send: 1, power: 1.1 },
  cave: { send: 0.6, power: 1.4 },
  cathedral: { send: 0.5, power: 1.6 },
};
/** A table goes on hearing the last rolls about this long, and the dice hold back their echo for it. */
const MEMORY_SECONDS = 6;

/**
 * How dice split between themselves and the space, so that the space moves them away and never makes them
 * louder. The square root keeps a gentle knob audible on a sound as short as a die, and a full one from
 * drowning it. `ease`: 1, or less to hold the space back.
 */
export function diceMix(space: HeardSpace | null, ease = 1): { dry: number; send: number } {
  if (!space) return { dry: 1, send: 0 };
  const { send: full, power } = SPACES[space.room];
  const send = full * Math.sqrt(Math.min(1, space.wet)) * ease;
  const dry = 1 / Math.sqrt(1 + power * send * send);
  return { dry, send: send * dry };
}

/**
 * The space of the soundboard around the dice. The room is built as soon as the board plays in it, as
 * building a cathedral takes several frames, which a throw would show.
 */
export class DiceRoom {
  /** What the space carries of a sound. */
  readonly input: AudioNode;
  /** Where the sound itself goes. */
  readonly direct: AudioNode;
  private readonly reverb: RoomReverb;
  private readonly send: GainTrack;
  private readonly dry: GainTrack;
  private room: RoomId = DEFAULT_ROOM;
  private space: HeardSpace | null = null;
  private rolls = 0;
  private lastRoll = 0;
  private ease = 1;

  constructor(private readonly context: BaseAudioContext, output: AudioNode) {
    // Rumble turns a long room to mud, and the snap's treble would come back from it as hiss.
    const low = context.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 180;
    const high = context.createBiquadFilter();
    high.type = 'lowpass';
    high.frequency.value = 3400;
    const send = context.createGain();
    this.send = new GainTrack(send.gain, 0, context);
    this.reverb = new RoomReverb(context, output);
    low.connect(high).connect(send);
    const out: SoundNode = send;
    out.connect(this.reverb.input);
    this.input = low;
    const direct = context.createGain();
    this.dry = new GainTrack(direct.gain, 1, context);
    direct.connect(output);
    this.direct = direct;
  }

  follow(space: HeardSpace | null): void {
    const now = this.context.currentTime;
    // Once the board is dry the last room only rings out.
    this.room = space?.room ?? this.room;
    this.space = space;
    this.reverb.follow({ id: this.room, fade: { at: now * 1000, ms: 0 } }, space !== null, new SoundClockMap(now, now * 1000, this.context.sampleRate));
    this.level();
  }

  /** Each of many rolls in a row rings a little less than the one before. */
  rollAgain(): void {
    const now = this.context.currentTime;
    this.rolls *= Math.exp((this.lastRoll - now) / MEMORY_SECONDS);
    this.lastRoll = now;
    this.ease = 1 / Math.sqrt(1 + this.rolls);
    this.rolls++;
    this.level();
  }

  private level(): void {
    const mix = diceMix(this.space, this.ease);
    for (const [track, target] of [[this.send, mix.send], [this.dry, mix.dry]] as const) {
      const settled = target === 0 || target === 1 ? track.target === target : Math.abs(target - track.target) < 0.001;
      if (!settled) track.move(target, this.context.currentTime, 0);
    }
  }
}
