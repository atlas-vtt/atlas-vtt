/**
 * A token seen from an eye over the middle of the view: its ring stands on the map with its top on the footprint, its
 * background lies sunk in the opening, and its art is one bent sheet that rises from under the ring to over it where it
 * overflows (`depthShader.ts` draws it). Lengths are in token radii around the token's centre; a height of 0 is the ring's top.
 */

/** How high a ring stands. Art sinks no deeper (`RELIEF.low`), or a gap would open between it and the foot of the wall. */
export const WALL = 0.1;
/** How far a ring's rounded edges lie under its top; a wall takes it from there to the map. */
export const ROUND = 0.05;
/** How deep the map lies for the shadows on it: deeper than the ring is high, so they are seen from above too. */
export const GROUND = -0.3;
/** The same for the art's shadow, which falls from higher: it stays beside its token and off the next one. */
export const ART_GROUND = -0.12;
/** How deep the background lies in the opening. */
export const FLOOR = -0.21;
/**
 * Heights in token radii: the art runs from `low` to `high`, `body` of that by how thick the figure is and the rest by
 * how far it leans out toward its overflow. `see` is how far a height of one shifts half the view's shorter side away
 * from its middle, `most` the shift it nears further out. Steeper art or a longer shift would fold or tear it.
 */
export const RELIEF = { low: -0.1, high: 0.36, body: 0.42, see: 0.62, most: 0.6 } as const;
/**
 * Art that stays within its ring: how high its thickest part rises in the middle, and from where on, by the ring's inner
 * edge, it comes down to a little under the ring's top (`rim`), where the ring shades it. An opening narrower than `wide` leaves it less height, by as much, or it would fold.
 */
export const WITHIN = { high: 0.27, from: 0.1, wide: 0.7, rim: -0.03 } as const;
/** Art this wide in radii is as thick as `RELIEF` says; smaller art is thinner by as much, so it is never steeper. */
export const FULL_WIDTH = 2.2;
/** How far past the token's parts the square it is drawn in reaches, in radii: for the lean at the view's edge and soft shadows. */
export const SQUARE_MARGIN = 0.45;

/**
 * How far past the ends of its slice the art still leans out, in degrees (below 0: within the slice): by the ends it has
 * come down to about the ring, so where the ring closes over it nothing stands high and stops at a line.
 */
export const LEANS = { from: -32, to: 18 } as const;
