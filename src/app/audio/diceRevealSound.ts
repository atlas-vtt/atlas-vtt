import type { DiceCrit } from '../tools/diceCrit';
import { POOLS, audio, jitter, prime, voice } from '../dice3d/audio/diceSamples';
import { SPIN_SECONDS } from '../dice3d/audio/diceFlight';
import { resultSound } from '../dice3d/audio/diceSounds';

/** A result card compresses the whole throw into the last turn and the same final impact. */
export async function playDiceReveal(crit: DiceCrit, volume: number): Promise<void> {
  if (volume <= 0) return;
  const c = audio();
  if (!c) return;
  await prime(c);
  if (c.state === 'closed') return;
  const now = c.currentTime;
  const rate = jitter(0.07);
  voice({ urls: POOLS.spin, offset: SPIN_SECONDS - 0.31 * rate, gain: 0.51, rate, cardVolume: volume, when: now });
  resultSound(crit, now + 0.31, volume);
}
