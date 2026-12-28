import type { Point } from '../types/visionTypes';
import type { WallChannel, WallSegment } from '../types/wallTypes';
import { bvhVisibilitySweep } from './bvhSweep';
import { placeableNumber, sweepableRadius, wallGridOf } from './wallGrid';

/**
 * The area `origin` sees up to `radius` with a corner only where its outline turns (`outlineThrough`),
 * asking no more walls than it must: in a cave of thousands of walls that is some hundred corners
 * where the full sweep writes tens of thousands. Null where the full sweep must run itself
 * (`culledSweep`): a limited wall in reach, a place or radius no grid works with.
 */
export function outlineSweep(origin: Point, radius: number, walls: readonly WallSegment[], channel?: WallChannel): Point[] | null {
  if (!placeableNumber(origin.x) || !placeableNumber(origin.y) || !sweepableRadius(radius)) return null;
  const grid = wallGridOf(walls);
  return grid && bvhVisibilitySweep(grid, origin, radius, channel);
}
