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

const WHEEL_SECONDS = 2.4;
const BREATH_SECONDS = 1.45;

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

    // The recording's clicks spread out until contact. Playing its end against the
    // landing keeps them with the die on a throw of any length.
    const rate = jitter(0.046);
    const wheelStart = Math.max(now, start + 0.08, end - WHEEL_SECONDS / rate);
    play({
      urls: POOLS.wheel, rate, when: wheelStart, gain: 0.16 * jitter(0.12),
      attack: Math.min(0.32, (end - wheelStart) * 0.4),
      offset: Math.max(0, WHEEL_SECONDS - (end - wheelStart) * rate),
      follow: (pan) => { wheel = { clock: c, pan, until: end }; },
    });

    // A warm breath of cloth under the clicks. It ebbs before contact: a bass that
    // grows into the landing tires the ear and takes the weight from the landing.
    const slow = 0.84 * jitter(0.1);
    const breathStart = Math.max(now, start + 0.14, end - BREATH_SECONDS / slow);
    const span = end - breathStart;
    play({
      urls: POOLS.spin, rate: slow, when: breathStart, gain: 0.3 * jitter(0.3),
      highpass: 330, lowpass: 620 * jitter(0.3),
      attack: span * 0.45, fade: { from: breathStart + span * 0.65, to: end },
      // Each throw catches another stretch of the recording.
      offset: Math.random() * (BREATH_SECONDS - span * slow),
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
