import type { DiceCrit } from '../tools/diceCrit';
import { POOLS, audio, jitter, prime, rollInSpace, voice } from '../dice3d/audio/diceSamples';
import { resultSound } from '../dice3d/audio/diceSounds';

const SPIN_SECONDS = 1.68;

/** A result card compresses the whole throw into the last turn and the same final impact. */
export async function playDiceReveal(crit: DiceCrit, volume: number): Promise<void> {
  if (volume <= 0) return;
  const c = audio();
  if (!c) return;
  await prime(c);
  if (c.state === 'closed') return;
  rollInSpace();
  const now = c.currentTime;
  const rate = jitter(0.07);
  voice({
    urls: POOLS.spin, highpass: 155, lowpass: 4600, offset: SPIN_SECONDS - 0.31 * rate,
    gain: 0.41, space: 0.1, rate, cardVolume: volume, when: now,
  });
  resultSound(crit, now + 0.31, volume);
}
