import { lerp } from '../../../../utils/math';
import { eased } from './lightEdge';
import { LAMP_HEIGHT, LAMP_RISE, SUN_FALL } from './lamps';

/** Where a light burns: from the token's middle in token radii, and its height over it. */
export type Place = readonly [x: number, y: number, height: number];

/**
 * A light over the token itself is most often one it carries. Taken as it is, right over the middle, it lights every side
 * alike, so the token looks flat, and throws the token's own shadow out all round it. So it counts as held out toward
 * where daylight comes from, more and more from `from` radii of the middle on: `aside` radii for the shape it gives, and
 * for its shadow so far that this falls to one side, `fall` radii for each its caster is high.
 */
const HELD = { from: 1.4, aside: 1.5, fall: 0.5, far: 40 } as const;

/** How far a light at `place` counts as carried: 1 over the token's middle, 0 from `HELD.from` radii on. */
const carried = ([x, y]: Place): number => 1 - eased(Math.hypot(x, y) / HELD.from);

/** Where a light at `place` shines from for the shape it gives the token. */
export function shapesFrom(place: Place): Place {
  const own = carried(place) * HELD.aside;
  return own > 0 ? [place[0] - SUN_FALL[0] * own, place[1] - SUN_FALL[1] * own, place[2]] : place;
}

/** Where a light at `place` hangs for the shadow it throws, which without a hand to hold it falls as from `free`. */
export function throwsFrom(place: Place, free: Place): Place {
  const own = carried(place);
  if (own <= 0) return free;
  const [x, y, height] = free;
  // A flame that burns up stands taller, and the shadow breathes with it.
  const fall = (HELD.fall * (LAMP_HEIGHT + LAMP_RISE * Math.hypot(place[0], place[1]))) / place[2];
  // Between the two by the way and the length the shadow falls, so it swings over as the light is taken up.
  const near = lerp(1 / height, 1 / HELD.far, own);
  return [lerp(x / height, -SUN_FALL[0] * fall, own) / near, lerp(y / height, -SUN_FALL[1] * fall, own) / near, 1 / near];
}
