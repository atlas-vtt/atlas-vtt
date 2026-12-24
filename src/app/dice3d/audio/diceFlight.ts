import { POOLS, audio, jitter, voice, whenReady, type Voice } from './diceSamples';
import type { DieAnim } from '../dieMotion';
import { LANDED_AT } from '../dieTour';

let serial = 0;
let wheel: { clock: BaseAudioContext; start: number; rise: number; end: number; angle: number; last: number } | null = null;
const stops: Array<() => void> = [];

function play(layer: Voice): void {
  const stop = voice(layer);
  if (stop) stops.push(stop);
}

// The last flick of the recording should pass just before contact. On fast throws
// enter partway through it, so doubling animation speed never shifts it up an octave.
export const SPIN_SECONDS = 1.68;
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
      // Fade the recorded clicks under the live ones as the spring releases.
      play({
        urls: POOLS.cast, gain: 0.68, rate: jitter(0.074),
        highShelf: { frequency: 3600, gainDb: -7, tailDb: -21, hold: 0.17, end: 0.235 },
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
        urls: POOLS.spin, rate: leadRate, gain: 0.25, highpass: 135, lowpass: 1650,
        when: rise, attack: lead, decay: lead + 3.8,
      });
    }
    play({
      ...SPIN,
      rate,
      gain: 0.54,
      // Keep the body of the sweep below its baked-in accelerating ticks.
      highpass: 205, lowpass: 1350,
      attack: crest - when,
      when,
      offset: Math.max(0, SPIN_SECONDS - (end - when) * rate),
    });
    wheel = { clock: c, start, rise: start + Math.min(0.21, seconds * 0.22), end, angle: 0, last: -Infinity };
  });
  return roll;
}

/** One shared rhythm for a handful, weighted towards the dice still moving. */
export function trackRoll(roll: number, dice: readonly { anim: DieAnim }[], speed: number, dt: number): void {
  if (roll !== serial || !wheel) return;
  const now = wheel.clock.currentTime;
  if (now < wheel.start || now >= wheel.end) return;
  let weight = 0;
  let energy = 0;
  let position = 0;
  for (const { anim } of dice) {
    if (anim.phase !== 'throw' || anim.delay > 0 || anim.t >= anim.tour.duration * LANDED_AT) continue;
    const omega = Math.hypot(...anim.w) * speed;
    weight += omega;
    energy += omega * omega;
    position += omega * anim.p[0] / anim.tour.wallX;
  }
  if (!weight) return;
  const spin = energy / weight;
  const pan = Math.max(-1, Math.min(1, position / weight));

  // One quarter turn per click. A single frame can cross two edges.
  // Reserve one 30 fps frame on the audio clock to retain their spacing.
  const step = Math.PI / 2;
  wheel.angle += spin * Math.min(dt, now - wheel.start, 0.04);
  while (wheel.angle >= step - 1e-9) {
    wheel.angle = Math.max(0, wheel.angle - step);
    const when = now + Math.max(0, 1 / 30 - wheel.angle / spin);
    if (when < wheel.last + 0.012 || when >= wheel.end - 0.04) continue;
    wheel.last = when;
    // Count turns from release, but leave the volume rise aligned with the end of the cast.
    const elapsed = Math.max(0, when - wheel.rise);
    const attack = Math.min(1, 0.45 + elapsed / 0.32);
    const accent = Math.min(1, elapsed / (wheel.end - wheel.rise));
    play({
      urls: POOLS.turn, when, pan: pan * 0.42,
      rate: jitter(0.064), gain: (0.143 + 0.25 * accent ** 3) * attack * jitter(0.38),
    });
  }
}

/** An older panel can settle or leave while the next throw is still in the air. */
export function rollEnd(roll?: number): void {
  if (roll !== undefined && roll !== serial) return;
  serial++;
  wheel = null;
  for (const stop of stops) stop();
  stops.length = 0;
}
