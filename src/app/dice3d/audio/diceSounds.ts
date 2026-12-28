import type { DiceCrit } from '../../tools/diceCrit';
import { POOLS, audio, disposeDiceSamples, jitter, voice, whenReady } from './diceSamples';
import { rollEnd } from './diceFlight';

export { rollEnd, rollStart, trackRoll } from './diceFlight';

let lastWall = -1;
let nextWall = 0;
let nextFloor = 0;
let lastLanding = -1;
let landings = 0;
// The higher metal notes cut through more than the softer plate notes.
const finishes = [
  ...POOLS.plate.map((url) => ({ url, gain: 0.45 })),
  ...POOLS.metal.map((url) => ({ url, gain: 0.34 })),
];
const INTERVALS = [-5, -2, 0, 3, 5];
let lastFinish = -1;

export function disposeDiceSounds(): void {
  rollEnd();
  disposeDiceSamples();
  lastWall = lastLanding = -1;
  nextWall = nextFloor = 0;
  landings = 0;
  lastFinish = -1;
}

// A handful of dice can strike together. Keep the rim distinct from the quieter
// table contacts and leave the centre clear for the final impact.
export function bank(intensity: number, pan = 0): void {
  const c = audio();
  if (!c || c.currentTime < nextWall) return;
  const crowded = c.currentTime - lastWall < 0.13;
  lastWall = c.currentTime;
  nextWall = lastWall + (crowded ? 0.078 : 0.032);
  const strength = (0.48 + 0.52 * intensity) * (crowded ? 0.46 : 1) * jitter(0.14);
  const position = pan * 0.72;
  voice({
    urls: POOLS.wood,
    rate: (2.6 - intensity * 0.4) * jitter(0.13),
    gain: strength * 0.67,
    space: 0.7,
    pan: position,
    highpass: 290,
    lowpass: 4600,
    decay: 0.06 + 0.029 * intensity,
  });
  voice({
    urls: POOLS.plate,
    rate: 1.68 * jitter(0.23),
    gain: strength * 0.55,
    space: 0.35,
    pan: position,
    highpass: 1400,
    lowpass: 7000,
    decay: 0.032,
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
    space: 0.7,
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
      space: 0.8,
      pan: pan * 0.48,
    });
  });
}

export function resultSound(crit: DiceCrit, when: number, cardVolume?: number): void {
  voice({
    urls: POOLS.seat, gain: 0.29, space: 0.8, highpass: 165, lowpass: 5000, decay: 0.58,
    rate: jitter(0.064), when, cardVolume,
  });
  // The landing snap has 10 ms of lead-in. Align each accent with that attack.
  const impact = when + 0.01;
  if (crit === 'high') {
    voice({ urls: POOLS.bloom, gain: 0.39, space: 1, rate: 1, highpass: 160, when: impact, cardVolume });
  } else if (crit === 'low') {
    voice({ urls: POOLS.hollow, gain: 0.11, space: 1, highpass: 150, decay: 0.42, rate: jitter(0.08), when, cardVolume });
    voice({
      urls: POOLS.wood, gain: 0.54, space: 1, highpass: 155, rate: 0.78 + Math.random() * 0.16, when: impact, cardVolume,
      lowpass: 1050 * jitter(0.38), decay: 0.52 * jitter(0.4),
    });
  } else {
    // Draw uniformly from the other finishes so two quick rolls always differ.
    const count = finishes.length - (lastFinish < 0 ? 0 : 1);
    const pick = Math.floor(Math.random() * count);
    lastFinish = lastFinish >= 0 && pick >= lastFinish ? pick + 1 : pick;
    const finish = finishes[lastFinish]!;
    // Keep the six timbres. A lower note opens out more gently, while a
    // bright one speaks quickly and leaves room for the next throw.
    const interval = INTERVALS[Math.floor(Math.random() * INTERVALS.length)]!;
    const rate = 2 ** (interval / 12) * jitter(0.036);
    const colour = interval / 5;
    voice({
      urls: [finish.url],
      rate,
      gain: finish.gain * (1 - 0.085 * colour) * jitter(0.15),
      space: 1,
      lowpass: (3300 + 630 * colour) * jitter(0.28),
      decay: (0.57 - 0.09 * colour) * jitter(0.16),
      // Metal and plate recordings have 22 ms of lead-in at their original pitch.
      offset: 0.022 - 0.01 * rate,
      attack: 0.003,
      when,
      cardVolume,
    });
  }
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
      space: 0.7,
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
      space: 0.3,
      highpass: 1200,
      decay: 0.16,
    });
    voice({
      urls: POOLS.glass,
      rate: 1.16 * pitch,
      gain: 0.013,
      space: 0.3,
      decay: 0.15,
    });
  });
}
