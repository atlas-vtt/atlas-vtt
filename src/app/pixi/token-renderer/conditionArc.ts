import type { Point } from '../../types/visionTypes';

/** Radius of a condition's badge on a token's ring, in UI units (a medium token is 62 wide). */
export const CONDITION_BADGE_RADIUS = 6.75;
/** What the badge's dark keyline and rim add to it. */
export const CONDITION_BADGE_RIM = 1;
/** How far such a badge reaches from its centre, in UI units; the instance number is as large. */
export const CONDITION_BADGE_REACH = CONDITION_BADGE_RADIUS + CONDITION_BADGE_RIM;

/** With more conditions than this the last badge counts those that have none. */
export const MOST_CONDITION_BADGES = 3;
/**
 * From one badge's middle to the next one's, in UI units: they lie over one another a little, and yet so far
 * apart that three of them are seen to go round the token. Closer together they read as a straight row.
 */
const PITCH = 12.6;
/** The middle of the token's upper left quarter: the instance number has the upper right, the bars and the name the foot. */
const QUARTER_MIDDLE = -0.75 * Math.PI;
/** Left free between a badge and a handle beside it, in UI units. */
const HANDLE_GAP = 0.75;

/**
 * Where the badges of `count` conditions stand on a token whose ring's middle is `ringRadius` from its own, at
 * `scale` world units to a UI unit: on the ring, the first towards the top, the rest following to the left.
 */
export function conditionPlaces(count: number, ringRadius: number, scale: number): Point[] {
  const badges = Math.min(count, MOST_CONDITION_BADGES);
  const step = 2 * Math.asin(Math.min(1, (PITCH * scale) / (2 * Math.max(ringRadius, scale))));
  return Array.from({ length: badges }, (_, i) => {
    const angle = QUARTER_MIDDLE + ((badges - 1) / 2 - i) * step;
    return { x: Math.cos(angle) * ringRadius, y: Math.sin(angle) * ringRadius };
  });
}

/** The least distance from the token's middle, straight up or to its left, at which a handle of `radius` is clear of those badges; 0 without any. */
export function clearOfConditions(count: number, ringRadius: number, scale: number, radius: number): number {
  const [first] = conditionPlaces(count, ringRadius, scale);
  if (!first) return 0;
  const apart = (CONDITION_BADGE_REACH + HANDLE_GAP) * scale + radius;
  return Math.abs(first.x) >= apart ? 0 : Math.sqrt(apart ** 2 - first.x ** 2) - first.y;
}
