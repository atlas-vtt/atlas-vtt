import { LOOK_SCALE, type Ring } from '../../tokenLooks/lookTypes';
import type { PictureRef, ShownRing } from '../../tokenLooks/shownLook';
import { clamp } from '../../utils/math';
import { RINGS_FOLDER } from './ringFiles';

/** How much taller than wide a ring's picture may be drawn, or wider than tall: no more than a ring may span. */
const MAX_ASPECT = LOOK_SCALE.max;

/**
 * The ring as a token shows it, its pictures as vault paths beside its file, each only once it is there
 * (`has`). What its file says of its size is held within what a token can show: its opening inside its picture.
 */
export function shownOwnRing(ring: Ring, has: (name: string) => boolean): ShownRing {
  const beside = (name: string): PictureRef => ({ kind: 'vault', path: `${RINGS_FOLDER}/${name}` });
  const present = (name: string | undefined): PictureRef | null => (name && has(name) ? beside(name) : null);
  const aspect = clamp(ring.aspect ?? 1, 1 / MAX_ASPECT, MAX_ASPECT);
  const { x, y, radius, reach } = ring.opening;
  return Object.freeze({
    id: ring.id,
    builtIn: false,
    picture: beside(ring.picture),
    animation: present(ring.animation),
    opening: { x: clamp(x, -1, 1), y: clamp(y, -aspect, aspect), radius: clamp(radius, 0, 1), ...(reach !== undefined && { reach: clamp(reach, 0, 2 * Math.max(1, aspect)) }) },
    aspect,
    shape: present(ring.shape),
    span: clamp(ring.span, LOOK_SCALE.min, LOOK_SCALE.max),
    recolours: ring.colouring === 'recolour',
    background: present(ring.background),
  });
}
