import type { DiceCrit } from '../tools/diceCrit';
import { POOLS, audio, jitter, prime, voice } from '../dice3d/audio/diceSamples';
import { resultSound } from '../dice3d/audio/diceSounds';

/** A result card compresses the whole throw into a short scatter and the same final impact. */
export async function playDiceReveal(crit: DiceCrit, volume: number): Promise<void> {
  if (volume <= 0) return;
  const c = audio();
  if (!c) return;
  await prime(c);
  if (c.state === 'closed') return;
  const now = c.currentTime;
  voice({ urls: POOLS.scatter, gain: 0.77, rate: 1.16 * jitter(0.1), cardVolume: volume, when: now });
  resultSound(crit, now + 0.31, volume);
}
