/**
 * The bend of a turning leaf: strips side by side from the hinge, each turned a little further than the one before
 * while the leaf rises and stands, so its free edge leads, and a little less once it is well over, so the edge trails
 * and the paper lies down from the spine outward. Pure.
 */

/** Strips across the leaf: six keeps the bend smooth while cutting strip canvases and Web Animations by 40%. */
export const STRIPS = 6;
/** How far, in degrees, the free edge leads or trails the leaf's turn at most. */
const BEND = 38;

const rad = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * The angle of each strip, from the hinge out, while the leaf as a whole stands at `angle` (0 lying on its first
 * side, 180 on the other): none bends lying flat; the edge leads most a third of the way, still leads upright, so the
 * leaf never shows only its edge, and trails a little from two thirds on. No strip turns past `limit`.
 */
export function stripAngles(angle: number, limit = 180, strips = STRIPS, bend = BEND): number[] {
  const lead = bend * Math.sin(rad(angle)) * Math.cos(rad(angle * 0.75));
  return Array.from({ length: strips }, (_, strip) => Math.min(limit, Math.max(0, angle + lead * ((strip + 0.5) / strips))));
}
