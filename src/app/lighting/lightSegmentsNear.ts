import type { WallSegment } from '../types/wallTypes';
import { neverChange } from '../vision/frozenWalls';
import { forCellRows, wallGridOf } from '../vision/wallGrid';
import type { SegmentsNear } from './lightPlacement';
import { blocksNothing, concerns, type Seg } from './segments';

/** A tile asks about solid walls (1). Clearance for reflected and area light includes limited ones (2) too. */
const lightMasks = new WeakMap<readonly WallSegment[], Uint8Array>();

function lightMask(walls: readonly WallSegment[]): Uint8Array {
  let mask = neverChange(walls) ? lightMasks.get(walls) : undefined;
  if (!mask) {
    mask = Uint8Array.from(walls, (wall) => (blocksNothing(wall) || !concerns(wall, 'light') ? 0 : wall.limited ? 2 : 1));
    if (neverChange(walls)) lightMasks.set(walls, mask);
  }
  return mask;
}

/**
 * The walls of `walls` a light's placement asks about (`placeLight`), read from the cells of the
 * walls' grid that come near a question: a wall lies in every cell it passes, so a wall nearer than
 * the margin lies in one of them. Undefined where the walls have no grid: then every wall is asked.
 */
export function lightSegmentsNear(walls: readonly WallSegment[], kind: 'solid' | 'all' = 'solid'): SegmentsNear | undefined {
  const grid = wallGridOf(walls);
  if (!grid) return undefined;
  const mask = lightMask(walls);
  const allowed = kind === 'solid' ? 1 : 3;
  const { coords, cols, starts, items } = grid;
  return (x0, y0, x1, y1, margin) => {
    const found: Seg[] = [];
    forCellRows(grid, x0, y0, x1, y1, margin, (row, first, last) => {
      for (let c = row * cols + first; c <= row * cols + last; c++) {
        for (let k = starts[c]!; k < starts[c + 1]!; k++) {
          const i = items[k]!;
          if (mask[i]! & allowed) found.push([coords[i * 4]!, coords[i * 4 + 1]!, coords[i * 4 + 2]!, coords[i * 4 + 3]!]);
        }
      }
    });
    return found;
  };
}
