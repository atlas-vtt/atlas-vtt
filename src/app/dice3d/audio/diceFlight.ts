import { POOLS, audio, jitter, voice, whenReady, type Voice } from './diceSamples';

let serial = 0;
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
    if (now - start < 0.12) play({ urls: POOLS.cast, gain: 0.68, rate: jitter(0.074) });

    const rate = Math.min(1.03, Math.max(0.97, SPIN_SECONDS / seconds)) * jitter(0.046);
    const when = Math.max(now, end - SPIN_SECONDS / rate);
    // Staggering a large pool can take a full second. Carry the low part
    // of the spin under those first dice until the final one takes over.
    const lead = when - now;
    if (lead > 0.42) {
      const leadRate = Math.min(1, SPIN_SECONDS / (lead + 0.72));
      play({
        urls: POOLS.spin, rate: leadRate, gain: 0.31, highpass: 135, lowpass: 1650,
        attack: lead, decay: lead + 3.8,
      });
    }
    play({
      ...SPIN,
      rate,
      gain: 0.54,
      attack: (end - when) * 0.76,
      when,
      offset: Math.max(0, SPIN_SECONDS - (end - when) * rate),
    });
    // A die rolls over its last few edges at widening intervals.
    for (const [i, lead] of [0.26, 0.225, 0.182, 0.13, 0.068].entries()) {
      const at = end - lead * jitter(0.036);
      if (at <= now) continue;
      play({
        urls: POOLS.facet,
        rate: (1.22 - i * 0.056) * jitter(0.1),
        gain: (0.078 + 0.034 * i) * jitter(0.28),
        when: at,
        highpass: 2700,
        pan: (Math.random() - 0.5) * 0.38,
      });
    }
  });
  return roll;
}

/** An older panel can settle or leave while the next throw is still in the air. */
export function rollEnd(roll?: number): void {
  if (roll !== undefined && roll !== serial) return;
  serial++;
  for (const stop of stops) stop();
  stops.length = 0;
}
