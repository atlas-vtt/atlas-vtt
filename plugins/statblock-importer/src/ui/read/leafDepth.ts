import { leafPages, leafReach, type LeafPlan } from './leafPlan';

/**
 * Where a turning leaf is seen from, given the room around its pages. A leaf rises toward the reader, so in perspective
 * its free edge stands taller than the page and reaches a little past its sides; the nearer the eye, the more. Each
 * turn takes the most depth its room allows, as deep as nine leaf widths' perspective at most, and is flat only where
 * there is no room. Where the room above and below differs, the eye moves toward the side with less, as a reader's
 * sits off the book's middle, so that edge rises less and the other more. Pure.
 */

/** The room around the pages' box, in CSS pixels, inside what can show the leaf. */
export interface Room {
  readonly above: number;
  readonly below: number;
  readonly left: number;
  readonly right: number;
}

export interface LeafView {
  /** In CSS pixels; `Infinity`: no perspective, the leaf seen flat. */
  readonly perspective: number;
  /** The height in the layer the eye looks along: the pages' middle where the room above and below is alike. */
  readonly originY: number;
}

/** The nearest eye, in leaf widths: seen from over the pages' middle, the free edge rises an eighth of half their height. */
const DEEPEST = 9;
/** Room kept free between the leaf and what cuts it. */
const MARGIN = 2;

/** How far a leaf seen from `view` reaches above and below its pages at most: its free edge as near as its width. */
export function riseOf(view: LeafView, plan: LeafPlan): { readonly above: number; readonly below: number } {
  const pages = leafPages(plan);
  const reach = leafReach(plan);
  const grows = reach / (view.perspective - reach);
  return { above: (view.originY - pages.top) * grows, below: (pages.top + pages.height - view.originY) * grows };
}

/** The view from which a leaf of `plan` shows as deep as it may and stays inside `room`. */
export function leafView(room: Room, plan: LeafPlan): LeafView {
  const pages = leafPages(plan);
  const reach = leafReach(plan);
  const most = pages.height / 2 / (DEEPEST - 1);
  const above = Math.max(0, Math.min(most, room.above - MARGIN));
  const below = Math.max(0, Math.min(most, room.below - MARGIN));
  // Two pages: the leaf passes both outer sides; one page stands up on its left edge and only ever reaches right.
  const side = (plan.faceAt180 ? Math.min(room.left, room.right) : plan.side === 1 ? room.right : room.left) - MARGIN;
  if (above + below <= 0 || side <= 0) return { perspective: Number.POSITIVE_INFINITY, originY: pages.top + pages.height / 2 };
  // A point as far from the hinge as the leaf is wide reaches furthest sideways turned toward the eye by
  // asin(reach / perspective): past the pages by reach / sqrt(1 - (reach / perspective)²) - reach.
  const forSide = reach / Math.sqrt(1 - 1 / (1 + side / reach) ** 2);
  const forRise = reach + (reach * pages.height) / (above + below);
  return { perspective: Math.max(forRise, forSide), originY: pages.top + (pages.height * above) / (above + below) };
}
