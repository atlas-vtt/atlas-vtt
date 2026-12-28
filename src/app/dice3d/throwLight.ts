import { LANDED_AT } from './dieTour';
import type { DieAnim } from './dieMotion';

export const GLEAM = 0.28;

/** The light catches the last falling edge and relaxes to the reading
 * level in real time, even when the dice run on a faster clock. */
export function landingLight(dice: readonly { anim: DieAnim }[], speed: number): number {
  let elapsed = Infinity;
  for (const { anim } of dice) {
    if (anim.delay > 0) return 0;
    const since = anim.t - anim.tour.duration * LANDED_AT + anim.restFor;
    elapsed = Math.min(elapsed, since / speed);
  }
  if (elapsed < 0) return 0;
  if (elapsed < 0.06) return 0.45 + Math.sin(elapsed / 0.06 * Math.PI / 2);
  return 1 + 0.45 * Math.max(0, (GLEAM - elapsed) / (GLEAM - 0.06)) ** 2;
}
