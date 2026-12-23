import type { ShownLook } from '../../tokenLooks/shownLook';

/** The art a combatant's card shows, and how: filling the card, or whole within it. */
export interface CardArt {
  /** A vault path. */
  readonly path: string;
  readonly fill: boolean;
}

/**
 * The bare art of a token wearing `look`, as the initiative cards show it, without a ring: the look's whole picture
 * where it has one, else the token's own art (`imagePath`). Art the map draws in a ring, and a whole picture, fill the
 * card; art the map draws without one brings its own outline (a frame painted into it, a cut-out figure), so it is
 * shown whole, nothing of it cut off.
 */
export function cardArtOf(look: ShownLook, imagePath: string): CardArt {
  const whole = look.art.picture?.kind === 'vault' ? look.art.picture.path : null;
  return { path: whole ?? imagePath, fill: whole !== null || look.ring !== null };
}
