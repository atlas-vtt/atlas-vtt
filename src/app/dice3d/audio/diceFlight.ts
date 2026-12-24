import { POOLS, audio, jitter, rollInSpace, voice, whenReady, type Voice } from './diceSamples';
import type { DieAnim } from '../dieMotion';
import { LANDED_AT } from '../dieTour';

let serial = 0;
let wheel: { clock: BaseAudioContext; pan: AudioParam; until: number } | null = null;
const stops: Array<() => void> = [];

function play(layer: Voice): void {
  const stop = voice(layer);
  if (stop) stops.push(stop);
}

const WHEEL_SECONDS = 2.4;
const BREATH_SECONDS = 1.6;

export function rollStart(seconds = 1.75): number {
  rollEnd();
  const roll = serial;
  const c = audio();
  if (!c) return roll;
  rollInSpace();
  const start = c.currentTime;
  const end = start + seconds;
  whenReady(() => {
    if (roll !== serial) return;
    const now = c.currentTime;
    if (end <= now) return;
    if (now - start < 0.12) {
      // Every roll opens with this, so it nudges more than it snaps. The recording
      // rings like a spring near 9.7 kHz and later swells into a low cloth swish.
      // The lowpass takes the one, the wheel takes over before the other.
      play({
        urls: POOLS.cast, gain: 0.52 * jitter(0.16), space: 0.4, rate: 0.95 * jitter(0.074), attack: 0.01,
        highpass: 180, lowpass: 1800, fade: { from: now + 0.2, to: now + 0.46 },
      });
    }

    // The recording's clicks spread out until contact. Playing its end against the
    // landing keeps them with the die on a throw of any length.
    const rate = jitter(0.046);
    const wheelStart = Math.max(now, start + 0.06, end - WHEEL_SECONDS / rate);
    play({
      urls: POOLS.wheel, rate, when: wheelStart, gain: 0.3 * jitter(0.12), space: 0.15, lowpass: 2400,
      // Loudest as the die leaves the hand, and still just there as it lands.
      attack: 0.05, fade: { from: wheelStart + 0.05, to: end + (end - wheelStart) * 0.35 },
      offset: Math.max(0, WHEEL_SECONDS - (end - wheelStart) * rate),
      follow: (pan) => { wheel = { clock: c, pan, until: end }; },
    });

    // A deep breath of cloth under the clicks builds the tension: it sets in with the
    // throw, grows until the die lands and breaks off there.
    const slow = 0.84 * jitter(0.1);
    const breathStart = Math.max(now, end - BREATH_SECONDS / slow);
    const span = end - breathStart;
    play({
      urls: POOLS.spin, rate: slow, when: breathStart, gain: 0.375 * jitter(0.16), space: 0.1,
      highpass: 85, lowpass: 4500 * jitter(0.3), attack: span,
      // The recording swells of its own accord towards its last flick.
      offset: BREATH_SECONDS - span * slow,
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
