import type { Point } from '../types/visionTypes';
import type { WallSegment } from '../types/wallTypes';
import { lightSegmentsNear } from './lightSegmentsNear';
import { crosses, segOf, solidSegments, splitBlocking } from './segments';

/** Whether no wall that stops light, wholly or in part, stands between `a` and `b`. */
export function lightLineClear(walls: readonly WallSegment[], a: Point, b: Point): boolean {
  const near = lightSegmentsNear(walls, 'all');
  if (near) return !near(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y), 1).some((segment) => crosses(a.x, a.y, b.x, b.y, segment));
  const blocking = splitBlocking(walls, 'light');
  return ![...solidSegments(blocking), ...blocking.limited.map(segOf)].some((segment) => crosses(a.x, a.y, b.x, b.y, segment));
}
