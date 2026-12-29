import { Q_SCALE, type QShape } from '../types/shapeTypes';
import type { WallSegment } from '../types/wallTypes';
import { signedAreaTwice } from './canonicalForm';
import { inflateShape, intersectShapes, subtractShapes, unionShapes } from './polygonClip';
import { areaOf, outlinesWithHoles, ringPoints, type RoomArea } from './rooms';
import { statuesOf } from './statueWalls';
import type { CarvedWalls } from './wallCarving';
import { edgesWithShapeOnLeft } from './wallSides';

/** In eighth pixels: a statue nearer to another is one with it, and nothing of its outline is narrower. */
const NARROW = 4 * Q_SCALE;
/** Less than this is a sliver and no statue: 64 square pixels, doubled, in eighth pixels. */
const LEAST_AREA = 2n * 64n * BigInt(Q_SCALE * Q_SCALE);

/**
 * Drawing statues (`statueWalls`) as shapes, as an edit of the map's walls: `area` becomes a statue,
 * one with those it touches, or with `taking` is cut off the statues it meets. A statue is what its
 * outline surrounds, so a hole in it is filled. Other walls stay as they are: a statue stands on a
 * room's floor and against its walls.
 */
export function statueEdit(area: RoomArea, walls: readonly WallSegment[], taking: boolean, chainId: string): CarvedWalls {
  const reach = taking ? area : inflateShape(area, NARROW);
  const met = statuesOf(walls).filter(({ space }) => intersectShapes(space, reach).length > 0);
  if (taking && met.length === 0) return { remove: [], add: [] };
  const before = unionShapes(met.flatMap(({ space }) => space), []);
  const after = evened(taking ? subtractShapes(before, area) : unionShapes(before, area));
  return {
    remove: met.flatMap((statue) => statue.walls.map((wall) => wall.id)),
    add: edgesWithShapeOnLeft(withoutHoles(after)).map(({ p1, p2 }) => ({
      type: 'solid', closed: true, chainId, blocks: 'light', direction: 'right', p1, p2,
    })),
  };
}

/** `shape` without what a shaky hand leaves: notches and gaps narrower than `NARROW` closed, spikes and necks as thin cut off. Walls so close together enclose nothing (`enclosedSpaces`). */
function evened(shape: QShape): QShape {
  const closed = inflateShape(inflateShape(shape, NARROW / 2, 'miter'), -NARROW, 'miter');
  return inflateShape(closed, NARROW / 2, 'miter');
}

function withoutHoles(shape: QShape): RoomArea {
  return areaOf(outlinesWithHoles(shape).filter(({ outline }) => signedAreaTwice(outline) >= LEAST_AREA).map(({ outline }) => {
    const flat = ringPoints(outline);
    return Array.from({ length: flat.length / 2 }, (_, i) => ({ x: flat[2 * i]!, y: flat[2 * i + 1]! }));
  }));
}
