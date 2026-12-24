import { dataUrlToArrayBuffer } from '../../audio/dataUrl';
import type { HeardSpace } from '../../sound/engine/heardSpace';
import { resumeOnGesture } from '../../sound/engine/audioUnlock';
import { followOutputDevice, forgetOutputFollower } from '../../sound/engine/outputDevice';
import { DiceRoom } from './diceRoom';
import cast from '../../sounds/dice-sfx/cast.mp3?inline';
import wheel1 from '../../sounds/dice-sfx/wheel-1.mp3?inline';
import wheel2 from '../../sounds/dice-sfx/wheel-2.mp3?inline';
import spin from '../../sounds/dice-sfx/spin.mp3?inline';
import wood from '../../sounds/dice-sfx/wood.mp3?inline';
import metal1 from '../../sounds/dice-sfx/metal-1.mp3?inline';
import metal2 from '../../sounds/dice-sfx/metal-2.mp3?inline';
import metal3 from '../../sounds/dice-sfx/metal-3.mp3?inline';
import plate1 from '../../sounds/dice-sfx/plate-1.mp3?inline';
import plate2 from '../../sounds/dice-sfx/plate-2.mp3?inline';
import plate3 from '../../sounds/dice-sfx/plate-3.mp3?inline';
import hollow from '../../sounds/dice-sfx/hollow.mp3?inline';
import facet1 from '../../sounds/dice-sfx/facet-1.mp3?inline';
import facet2 from '../../sounds/dice-sfx/facet-2.mp3?inline';
import facet3 from '../../sounds/dice-sfx/facet-3.mp3?inline';
import seat from '../../sounds/dice-sfx/seat.mp3?inline';
import bloom from '../../sounds/dice-sfx/bloom.mp3?inline';
import glass from '../../sounds/dice-sfx/impactglass-light-002.mp3?inline';

export const POOLS = {
  cast: [cast],
  wheel: [wheel1, wheel2],
  spin: [spin],
  wood: [wood],
  metal: [metal1, metal2, metal3],
  plate: [plate1, plate2, plate3],
  hollow: [hollow],
  facet: [facet1, facet2, facet3],
  seat: [seat],
  bloom: [bloom],
  glass: [glass],
};

const MASTER = 0.55;
let volume = 1;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let output: DynamicsCompressorNode | null = null;
/** Follows the dice volume as `master` does, on the way to the room. */
let masterSend: GainNode | null = null;
let room: DiceRoom | null = null;
let space: HeardSpace | null = null;
let primed: Promise<void> | null = null;
let ready = false;
const decoded = new Map<string, AudioBuffer>();

export function audio(): AudioContext | null {
  if (typeof window === 'undefined' || typeof window.AudioContext === 'undefined') return null;
  if (ctx === null) {
    try {
      ctx = new window.AudioContext();
    } catch {
      return null;
    }
    resumeOnGesture(ctx);
    followOutputDevice(ctx);
    master = ctx.createGain();
    master.gain.value = masterLevel();
    // A card or an exploding die may arrive over the previous landing's bass tail.
    output = ctx.createDynamicsCompressor();
    output.threshold.value = -4;
    output.knee.value = 3;
    output.ratio.value = 16;
    output.attack.value = 0.001;
    output.release.value = 0.14;
    output.connect(ctx.destination);
    room = new DiceRoom(ctx, output);
    master.connect(room.direct);
    masterSend = ctx.createGain();
    masterSend.gain.value = masterLevel();
    masterSend.connect(room.input);
    room.follow(space);
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx;
}

export function masterLevel(): number {
  return MASTER * volume;
}

export function setDiceVolume(next: number): void {
  volume = Math.min(1, Math.max(0, next));
  if (!ctx) return;
  master?.gain.setValueAtTime(masterLevel(), ctx.currentTime);
  masterSend?.gain.setValueAtTime(masterLevel(), ctx.currentTime);
}

/** The space the soundboard plays in, told again and again while it plays; null for none. */
export function setDiceSpace(next: HeardSpace | null): void {
  space = next;
  room?.follow(space);
}

export function rollInSpace(): void {
  room?.rollAgain();
}

export function prime(c: AudioContext): Promise<void> {
  primed ??= Promise.all(Object.values(POOLS).flat().map(async (url) => {
    try {
      const buffer = await c.decodeAudioData(dataUrlToArrayBuffer(url));
      if (ctx === c) decoded.set(url, buffer);
    } catch {
      // A missing layer must not silence the other samples.
    }
  })).then(() => {
    if (ctx === c) ready = true;
  });
  return primed;
}

export function disposeDiceSamples(): void {
  if (ctx) forgetOutputFollower(ctx);
  ctx?.close().catch(() => undefined);
  ctx = null;
  master = null;
  output = null;
  masterSend = null;
  room = null;
  primed = null;
  ready = false;
  decoded.clear();
}

export function warmDiceSounds(): void {
  const c = audio();
  if (c) void prime(c);
}

export function whenReady(play: (c: AudioContext) => void): void {
  const c = audio();
  if (!c) return;
  if (ready) play(c);
  else void prime(c).then(() => {
    if (ctx === c) play(c);
  });
}

export interface Voice {
  urls: string[];
  rate: number;
  gain: number;
  /** How much of it the soundboard's space carries, 0 to 1. What spins on for long blurs there, a single hit opens it. */
  space: number;
  when?: number;
  pan?: number;
  lowpass?: number;
  highpass?: number;
  attack?: number;
  decay?: number;
  /** Holds the level until `from`, then fades out and stops at `to`. */
  fade?: { from: number; to: number };
  /** Hands out the position, for a voice that moves while it plays. */
  follow?: (pan: AudioParam) => void;
  offset?: number;
  /** Cards already include the effects and dice settings. Bypass the 3D slider for them. */
  cardVolume?: number | undefined;
}

export function voice({
  urls, rate, gain, space: share, when, pan = 0, lowpass, highpass, decay, fade, follow, offset = 0,
  attack = offset > 0 ? 0.012 : 0, cardVolume,
}: Voice): (() => void) | null {
  const c = ctx;
  const url = urls[Math.floor(Math.random() * urls.length)];
  const buffer = url && decoded.get(url);
  if (!c || !master || !masterSend || !room || !buffer || offset >= buffer.duration) return null;

  const at = when ?? c.currentTime;
  const source = c.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;

  const env = c.createGain();
  const level = cardVolume === undefined ? gain : gain * MASTER * cardVolume;
  if (attack > 0) {
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + attack);
  } else {
    env.gain.setValueAtTime(level, at);
  }
  if (fade) {
    env.gain.setValueAtTime(level, fade.from);
    env.gain.linearRampToValueAtTime(0, fade.to);
  } else if (decay !== undefined) {
    env.gain.exponentialRampToValueAtTime(level * 0.0016, at + decay);
  }

  let tail: AudioNode = source.connect(env);
  for (const type of ['highpass', 'lowpass'] as const) {
    const frequency = type === 'highpass' ? highpass : lowpass;
    if (frequency === undefined) continue;
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = 0.7;
    tail = tail.connect(filter);
  }
  if ((pan !== 0 || follow) && typeof c.createStereoPanner === 'function') {
    const panner = c.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    if (follow) {
      // Upmix the mono wheel first so centre pan preserves its original level.
      panner.channelCountMode = 'explicit';
      follow(panner.pan);
    }
    tail = tail.connect(panner);
  }
  tail.connect(cardVolume === undefined ? master : room.direct);
  if (share > 0) {
    const send = c.createGain();
    send.gain.value = share;
    tail.connect(send).connect(cardVolume === undefined ? masterSend : room.input);
  }
  source.start(at, offset);
  if (fade) source.stop(fade.to);
  else if (decay !== undefined) source.stop(at + decay + 0.01);

  return () => {
    // Cutting a low-frequency swell at an arbitrary frame makes a click.
    const now = c.currentTime;
    if (now <= at) {
      source.stop(now);
      return;
    }
    if (typeof env.gain.cancelAndHoldAtTime === 'function') env.gain.cancelAndHoldAtTime(now);
    else env.gain.cancelScheduledValues(now);
    env.gain.setTargetAtTime(0, now, 0.003);
    source.stop(now + 0.018);
  };
}

export const jitter = (spread: number): number => 1 + (Math.random() - 0.5) * spread;
