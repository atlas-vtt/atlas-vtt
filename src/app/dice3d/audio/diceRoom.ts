import type { SoundNode } from '../../sound/engine/audioNodes';
import type { HeardSpace } from '../../sound/engine/heardSpace';
import { GainTrack } from '../../sound/engine/gainTrack';
import { RoomReverb } from '../../sound/engine/roomReverb';
import { SoundClockMap } from '../../sound/engine/soundClockMap';
import { DEFAULT_ROOM, type RoomId } from '../../sound/soundTypes';

/** What a landing sends where the soundboard's knob is all the way up. */
const FULL_SEND = 0.5;
/** A table goes on hearing the last rolls about this long, and the dice hold back their echo for it. */
const MEMORY_SECONDS = 6;

/** The square root keeps a gentle knob audible on a sound as short as a die, and a full one from drowning it. */
export const diceSend = (wet: number): number => FULL_SEND * Math.sqrt(Math.min(1, wet));

/**
 * The space of the soundboard around the dice. The room is built as soon as the board plays in it, as
 * building a cathedral takes several frames, which a throw would show.
 */
export class DiceRoom {
  readonly input: AudioNode;
  private readonly reverb: RoomReverb;
  private readonly send: GainTrack;
  private room: RoomId = DEFAULT_ROOM;
  private wet = 0;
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
    this.send = new GainTrack(send.gain, 0);
    this.reverb = new RoomReverb(context, output);
    low.connect(high).connect(send);
    const out: SoundNode = send;
    out.connect(this.reverb.input);
    this.input = low;
  }

  follow(space: HeardSpace | null): void {
    const now = this.context.currentTime;
    // Once the board is dry the last room only rings out.
    this.room = space?.room ?? this.room;
    this.wet = space?.wet ?? 0;
    this.reverb.follow({ id: this.room, fade: { at: now * 1000, ms: 0 } }, this.wet > 0, new SoundClockMap(now, now * 1000, this.context.sampleRate));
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
    const target = diceSend(this.wet) * this.ease;
    if (Math.abs(target - this.send.target) > 0.001 || (target === 0 && this.send.target > 0)) this.send.move(target, this.context.currentTime, 0);
  }
}
