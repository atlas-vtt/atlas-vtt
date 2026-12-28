import type { Point } from '../types/visionTypes';
import type { WallChannel, WallSegment } from '../types/wallTypes';
import { blocksNothing, concerns } from '../lighting/segments';
import { distSqToSegment, isOnBlockingSide } from './visionGeometry';

/**
 * Whether `wall` stops what comes from `origin`: open doors never do, one-way walls only from
 * one side, and a wall that blocks one thing only stops `channel` when that is its thing.
 * Without a channel every wall counts whatever it blocks, so a caller that forgets to say what
 * it asks for is stopped by more walls, never by fewer.
 */
export function blocksFrom(wall: WallSegment, origin: Point, channel?: WallChannel): boolean {
  if (blocksNothing(wall) || (channel && !concerns(wall, channel))) return false;
  return !wall.direction || isOnBlockingSide(origin, wall.p1, wall.p2, wall.direction);
}

/** Whether `wall` blocks `channel` from `origin` and comes within `radius` of it (`radiusSq` = radius²). */
export function blocksInReach(wall: WallSegment, origin: Point, radiusSq: number, channel?: WallChannel): boolean {
  return blocksFrom(wall, origin, channel) && distSqToSegment(origin, wall.p1, wall.p2) <= radiusSq;
}

const STOPS_LIGHT = 1, STOPS_SIGHT = 2, STOPS_ANY = 4, ONE_WAY = 8, LIMITED = 16;

/** Per wall, what a sweep reads of it: which channels it stops, whether from one side only, and whether it is limited. */
export function wallKinds(walls: readonly WallSegment[]): Uint8Array {
  return Uint8Array.from(walls, (wall) => (blocksNothing(wall) ? 0
    : STOPS_ANY | (concerns(wall, 'light') ? STOPS_LIGHT : 0) | (concerns(wall, 'sight') ? STOPS_SIGHT : 0) | (wall.direction ? ONE_WAY : 0) | (wall.limited ? LIMITED : 0)));
}

/** `blocksFrom` for wall `i` of `walls`, from what `wallKinds` noted of it. */
export function kindBlocksFrom(kinds: Uint8Array, walls: readonly WallSegment[], i: number, origin: Point, channel?: WallChannel): boolean {
  const kind = kinds[i]!;
  if ((kind & (channel === 'light' ? STOPS_LIGHT : channel === 'sight' ? STOPS_SIGHT : STOPS_ANY)) === 0) return false;
  if ((kind & ONE_WAY) === 0) return true;
  const wall = walls[i]!;
  return isOnBlockingSide(origin, wall.p1, wall.p2, wall.direction!);
}

/** Whether wall `i` is a limited one, from what `wallKinds` noted of it. */
export function kindLimited(kinds: Uint8Array, i: number): boolean {
  return (kinds[i]! & LIMITED) !== 0;
}
