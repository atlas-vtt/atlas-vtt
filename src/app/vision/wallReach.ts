import type { Point } from '../types/visionTypes';
import type { WallChannel, WallSegment } from '../types/wallTypes';
import { blocksNothing, concerns } from '../lighting/segments';
import { distSqToSegment, isOnBlockingSide } from './visionGeometry';

/** Bit flags per wall stored on a fixed `WallGrid` so queries avoid reading wall objects. */
export const WALL_SIGHT = 1;
export const WALL_LIGHT = 2;
export const WALL_ANY = 4;
export const WALL_LIMITED = 8;
export const WALL_LEFT = 16;
export const WALL_RIGHT = 32;
export const WALL_ONE_WAY = WALL_LEFT | WALL_RIGHT;

/** Precomputes static blocking flags for every wall of an immutable wall array. */
export function wallKinds(walls: readonly WallSegment[]): Uint8Array {
  const kinds = new Uint8Array(walls.length);
  for (let i = 0; i < walls.length; i++) {
    const wall = walls[i]!;
    if (blocksNothing(wall)) continue;
    let flags = WALL_ANY;
    if (concerns(wall, 'sight')) flags |= WALL_SIGHT;
    if (concerns(wall, 'light')) flags |= WALL_LIGHT;
    if (wall.limited) flags |= WALL_LIMITED;
    if (wall.direction === 'left') flags |= WALL_LEFT;
    else if (wall.direction === 'right') flags |= WALL_RIGHT;
    kinds[i] = flags;
  }
  return kinds;
}

/** Whether precomputed wall `i` blocks `channel` from `origin`. */
export function kindBlocksFrom(
  kinds: Uint8Array,
  coords: Float64Array,
  i: number,
  origin: Point,
  channel?: WallChannel,
): boolean {
  const flags = kinds[i]!;
  const need = channel === 'sight' ? WALL_SIGHT : channel === 'light' ? WALL_LIGHT : WALL_ANY;
  if ((flags & need) === 0) return false;
  if ((flags & WALL_ONE_WAY) === 0) return true;
  const at = i * 4;
  const x1 = coords[at]!, y1 = coords[at + 1]!, x2 = coords[at + 2]!, y2 = coords[at + 3]!;
  const dx = x2 - x1, dy = y2 - y1;
  if (dx * dx + dy * dy < 1e-20) return false;
  const vx = origin.x - 0.5 * (x1 + x2), vy = origin.y - 0.5 * (y1 + y2);
  return (flags & WALL_LEFT) !== 0 ? (-dy * vx + dx * vy) > 0 : (dy * vx - dx * vy) > 0;
}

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
