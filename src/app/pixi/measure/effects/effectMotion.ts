import type { MeasureEffect } from '../../../measure/measureEffects';
import type { DriftVelocities } from '../../utils/mapMotion';

/**
 * The four drifts each look's shader reads (`uDriftA.xy`, `.zw`, `uDriftB.xy`, `.zw`), as it names
 * them there, each a pair (x, y) in cells a second over the map; up the screen is the way flames rise.
 */
const DRIFTS: Readonly<Record<MeasureEffect, DriftVelocities>> = {
  // The fire's body and tongues (each at a part of it), unused, the turbulence that bends them, embers.
  fire: [0, -0.32, 0, -0.66, 0.03, -0.13, 0.02, -0.45],
  // The breath that moves how far the rime reaches, the mist over it; the ice and its crystals lie still.
  frost: [0.022, 0.012, -0.015, 0.02, 0, 0, 0, 0],
  // The charged haze.
  lightning: [0.03, -0.02, 0, 0, 0, 0, 0, 0],
  // Two banks of fog crossing, and the slow field that rolls them.
  mist: [0.085, 0.028, -0.05, 0.07, 0.03, -0.06, 0, 0],
  // Motes; the rays turn by the clock.
  radiance: [0.012, -0.03, 0, 0, 0, 0, 0, 0],
  // The field that curls it, the dark itself, its finer wisps.
  shadow: [0.045, 0.06, -0.06, 0.02, 0.05, -0.09, 0, 0],
};

/** The moment an effect shows while nothing moves (maps not animated, reduced motion): past every look's first seconds. */
export const EFFECT_STILL_SECONDS = 23.4;

/** The drift velocities of `effect`, for its `DriftTrack`. */
export function effectVelocities(effect: MeasureEffect): DriftVelocities {
  return DRIFTS[effect];
}
