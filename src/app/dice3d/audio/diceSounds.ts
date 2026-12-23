import type { DiceCrit } from '../../tools/diceCrit';
import { POOLS, audio, disposeDiceSamples, jitter, voice, whenReady } from './diceSamples';
import { rollEnd } from './diceFlight';

export { rollEnd, rollStart } from './diceFlight';

let lastWall = -1;
let nextWall = 0;
let nextFloor = 0;
let lastLanding = -1;
let landings = 0;

export function disposeDiceSounds(): void {
  rollEnd();
  disposeDiceSamples();
  lastWall = lastLanding = -1;
  nextWall = nextFloor = 0;
  landings = 0;
}

// A handful of dice can strike together. Keep the rim distinct from the quieter
// table contacts and leave the centre clear for the final impact.
export function bank(intensity: number, pan = 0): void {
  const c = audio();
  if (!c || c.currentTime < nextWall) return;
  const crowded = c.currentTime - lastWall < 0.17;
  lastWall = c.currentTime;
  nextWall = lastWall + (crowded ? 0.123 : 0.073) * jitter(0.7);
  voice({
    urls: POOLS.facet,
    rate: (1.14 - intensity * 0.24) * jitter(0.18),
    gain: (0.024 + intensity * 0.06) * (crowded ? 0.46 : 1),
    pan: pan * 0.56,
    lowpass: 720 + intensity * 680,
  });
}

export function bounce(intensity: number, pan: number): void {
  const c = audio();
  if (!c || intensity < 0.2 || c.currentTime < nextFloor || c.currentTime - lastWall < 0.067) return;
  nextFloor = c.currentTime + 0.148 * jitter(0.58);
  voice({
    urls: POOLS.facet,
    rate: (0.96 - intensity * 0.26) * jitter(0.15),
    gain: 0.022 + intensity * 0.102,
    pan: pan * 0.4,
    lowpass: 650 + intensity * 570,
  });
}

export function rattle(pan = 0): void {
  whenReady((c) => {
    const gap = c.currentTime - lastLanding;
    if (gap < 0.036) return;
    landings = gap < 0.45 ? landings + 1 : 0;
    lastLanding = c.currentTime;
    voice({
      urls: POOLS.facet,
      rate: 1.02 * jitter(0.2),
      gain: 0.11 / Math.sqrt(1 + landings),
      pan: pan * 0.48,
    });
  });
}

export function resultSound(crit: DiceCrit, when: number, cardVolume?: number): void {
  voice({ urls: POOLS.seat, gain: 0.64, rate: jitter(0.064), when, cardVolume });
  if (crit === null) return;
  const high = crit === 'high';
  voice({
    urls: high ? POOLS.bloom : POOLS.hollow,
    gain: high ? 0.075 : 0.24,
    rate: jitter(0.034),
    when: when + 0.018,
    cardVolume,
  });
}

export function reveal(crit: DiceCrit): void {
  whenReady((c) => resultSound(crit, c.currentTime));
}

export function burst(downwards = false): void {
  whenReady(() => {
    voice({
      urls: POOLS.glass,
      rate: (downwards ? 0.62 : 1.25) * jitter(0.08),
      gain: 0.18,
      highpass: downwards ? 300 : 900,
      ...(downwards && { lowpass: 3200 }),
      decay: downwards ? 0.3 : 0.22,
    });
  });
}

export function ratchet(step = 0): void {
  whenReady(() => {
    const pitch = Math.pow(1.055, Math.min(6, step));
    voice({
      urls: POOLS.facet,
      rate: 1.54 * pitch * jitter(0.04),
      gain: 0.07,
      highpass: 1200,
      decay: 0.16,
    });
    voice({
      urls: POOLS.glass,
      rate: 1.16 * pitch,
      gain: 0.013,
      decay: 0.15,
    });
  });
}
