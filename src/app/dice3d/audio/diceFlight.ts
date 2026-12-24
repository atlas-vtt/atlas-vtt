import { POOLS, audio, jitter, voice, whenReady, type Voice } from './diceSamples';
import type { DieAnim } from '../dieMotion';
import { LANDED_AT } from '../dieTour';

let serial = 0;
let wheel: { clock: BaseAudioContext; pan: AudioParam; until: number } | null = null;
const stops: Array<() => void> = [];

function play(layer: Voice): void {
  const stop = voice(layer);
  if (stop) stops.push(stop);
}

// The last flick of the recording should pass just before contact. On fast throws
// enter partway through it, so doubling animation speed never shifts it up an octave.
export const SPIN_SECONDS = 1.68;
const WHEEL_SECONDS = 2.4;
export const SPIN = { urls: POOLS.spin, highpass: 155, lowpass: 4600 };

export function rollStart(seconds = 1.75): number {
  rollEnd();
  const roll = serial;
  const c = audio();
  if (!c) return roll;
  const start = c.currentTime;
  const end = start + seconds;
  whenReady(() => {
    if (roll !== serial) return;
    const now = c.currentTime;
    if (end <= now) return;
    if (now - start < 0.12) {
      // Tame the spring's metallic ring, then let the wheel clicks through.
      // The recording swells into a low cloth swish after its clicks. Heard on
      // every throw it tires the ear, so the wheel takes over before it.
      play({
        urls: POOLS.cast, gain: 0.6 * jitter(0.16), rate: jitter(0.074), attack: 0.006,
        highpass: 180, fade: { from: now + 0.24, to: now + 0.46 },
        highShelf: { frequency: 3600, gainDb: -10, hold: 0.17, end: 0.235 },
      });
    }

    const rate = Math.min(1.03, Math.max(0.97, SPIN_SECONDS / seconds)) * jitter(0.046);
    // Give the opening wheel a few clicks on its own. Trim the front of the
    // sweep so its crest and final flick still fall on the same frames.
    const rise = Math.max(now, start + Math.min(0.32, seconds * 0.2));
    const spinStart = Math.max(now, end - SPIN_SECONDS / rate);
    const when = Math.max(rise, spinStart);
    const crest = spinStart + (end - spinStart) * 0.76;
    // Staggering a large pool can take a full second. Carry the low part
    // of the spin under those first dice until the final one takes over.
    if (when - now > 0.42) {
      const lead = when - rise;
      const leadRate = Math.min(1, SPIN_SECONDS / (lead + 0.72));
      play({
        urls: POOLS.spin, rate: leadRate, gain: 0.2, highpass: 420, lowpass: 1650,
        when: rise, attack: lead, decay: lead + 3.8,
      });
    }
    play({
      ...SPIN,
      rate,
      gain: 0.54,
      // Only the body under the wheel. Its own flicks would beat against the edges.
      highpass: { from: 620, to: 205, at: crest },
      lowpass: 420,
      attack: crest - when,
      when,
      offset: Math.max(0, SPIN_SECONDS - (end - when) * rate),
    });
    // The recording purrs, rings, then opens into single edges that spread out
    // until contact. Playing its end against the landing keeps those stages with
    // the die on a throw of any length.
    const wheelStart = Math.max(now, start + 0.08, end - WHEEL_SECONDS / rate);
    play({
      urls: POOLS.wheel, rate, when: wheelStart, gain: 0.27 * jitter(0.12),
      attack: Math.min(0.16, (end - wheelStart) * 0.4),
      offset: Math.max(0, WHEEL_SECONDS - (end - wheelStart) * rate),
      follow: (pan) => { wheel = { clock: c, pan, until: end }; },
    });
  });
  return roll;
}

/** One wheel follows the moving dice. A nearly settled die contributes
 * little to the position of a hand still tumbling across the tray. */
export function trackRoll(roll: number, dice: readonly { anim: DieAnim }[]): void {
  if (roll !== serial || !wheel) return;
  const now = wheel.clock.currentTime;
  if (now >= wheel.until) return;
  let weight = 0;
  let position = 0;
  for (const { anim } of dice) {
    if (anim.phase !== 'throw' || anim.delay > 0 || anim.t >= anim.tour.duration * LANDED_AT) continue;
    const omega = Math.hypot(...anim.w);
    weight += omega;
    position += omega * anim.p[0] / anim.tour.wallX;
  }
  const pan = weight ? Math.max(-1, Math.min(1, position / weight)) : 0;
  wheel.pan.setTargetAtTime(pan * 0.38, now, 0.025);
}

/** An older panel can settle or leave while the next throw is still in the air. */
export function rollEnd(roll?: number): void {
  if (roll !== undefined && roll !== serial) return;
  serial++;
  wheel = null;
  for (const stop of stops) stop();
  stops.length = 0;
}
