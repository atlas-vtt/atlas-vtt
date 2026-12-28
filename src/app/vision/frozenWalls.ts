import type { WallSegment } from '../types/wallTypes';

const known = new WeakSet<readonly WallSegment[]>();

/**
 * Whether `walls`, every wall in it and its ends are frozen, as the store's are: nothing can write
 * them, so what is worked out from such a list holds for as long as the list is there. A list
 * found so is not looked at again: reading thousands of walls at every step of a drag took milliseconds.
 */
export function neverChange(walls: readonly WallSegment[]): boolean {
  if (known.has(walls)) return true;
  if (!Object.isFrozen(walls) || !walls.every((wall) => Object.isFrozen(wall) && Object.isFrozen(wall.p1) && Object.isFrozen(wall.p2))) return false;
  known.add(walls);
  return true;
}
