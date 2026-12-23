import { POOLS, audio, jitter, voice, whenReady, type Voice } from './diceSamples';

let serial = 0;
const stops: Array<() => void> = [];

function play(layer: Voice): void {
  const stop = voice(layer);
  if (stop) stops.push(stop);
}

// The last flick of the recording should pass just before contact. On fast throws
// enter partway through it, so doubling animation speed never shifts it up an octave.
const SPIN_SECONDS = 1.48;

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
    if (now - start < 0.12) play({ urls: POOLS.cast, gain: 0.91, rate: jitter(0.13) });

    const rate = Math.min(1.24, Math.max(0.84, SPIN_SECONDS / (seconds * 0.89))) * jitter(0.08);
    const when = Math.max(now, end - SPIN_SECONDS / rate);
    play({
      urls: POOLS.spin,
      rate,
      gain: 0.45,
      when,
      offset: Math.max(0, SPIN_SECONDS - (end - when) * rate),
    });
    if (end - now < 0.14) return;
    play({
      urls: POOLS.scatter,
      rate: (seconds < 1 ? 1.14 : 0.88) * jitter(0.18),
      gain: 0.21,
      when: Math.max(now, end - Math.min(seconds * 0.62, 0.59)),
      pan: (Math.random() - 0.5) * 0.4,
    });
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
