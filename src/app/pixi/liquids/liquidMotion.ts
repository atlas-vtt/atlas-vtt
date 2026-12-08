import type { LiquidKind } from '../../types/liquidTypes';
import type { DriftVelocities } from '../utils/mapMotion';

/**
 * The four drifts each kind's shader reads (`uDriftA.xy`, `.zw`, `uDriftB.xy`, `.zw`), as it names
 * them there, each a pair (across, along) in cells a second along the surface's frame (its flow, or
 * the map's axes). In a flowing surface's frame `along` is downstream; a still one drifts in place.
 */
const DRIFTS: Readonly<Record<LiquidKind, { flowing: DriftVelocities; still: DriftVelocities }>> = {
  water: {
    // The body drifting downstream, the ripples at Saver (above it the shader carries them at the
    // current's own speed), glints riding the current, unused.
    flowing: [0, 0.24, 0, 0.28, 0, 0.26, 0, 0],
    // A breath of air over still water: its body and glints sway; the flow noise does the rest.
    still: [0.012, 0.007, 0, 0, 0.012, 0.007, 0, 0],
  },
  lava: {
    // Churn, plates, heat, fine crust grain: everything molten creeps.
    flowing: [0.01, 0.035, 0, 0.05, -0.012, 0.03, 0, 0.05],
    still: [0.012, 0.008, -0.006, 0.01, 0.01, -0.012, -0.006, 0.01],
  },
  acid: {
    // Slow pigment drift, unused, bubbles creeping downstream, unused.
    flowing: [0.006, 0.024, -0.02, 0.2, 0, 0.012, 0, 0],
    still: [0.008, 0.005, -0.025, 0.03, 0, 0, 0, 0],
  },
};

/** The drift velocities of a surface of `kind`, for its `DriftTrack`. */
export function liquidVelocities(kind: LiquidKind, flowing: boolean): DriftVelocities {
  return DRIFTS[kind][flowing ? 'flowing' : 'still'];
}
