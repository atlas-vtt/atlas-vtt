import { Q_SCALE } from '../types/shapeTypes';
import type { Point } from '../types/visionTypes';
import type { WallSegment } from '../types/wallTypes';
import { blocksFrom } from '../vision/wallReach';
import { filledPieces } from './polygonFill';
import type { RoomArea } from './rooms';
import { shapeContains } from './shapeContains';
import { beside, distanceTo } from './wallSides';
import { enclosedSpaces } from './wallSpaces';

/** How far beside a wall its inner side is looked for, in pixels: less than a narrow notch is wide. */
const ASIDE = 1;

/** Whether a wall is one of a thing that stands in the light (`statueWalls`). */
export function isStatueWall(wall: WallSegment): boolean {
  return wall.blocks === 'light' && wall.direction !== undefined;
}

/**
 * What makes `walls` the outline of a thing that stands in the light, a statue, a pillar, a cupboard:
 * light falls onto it and does not leave it again, so it is lit and casts a shadow, and sight
 * passes it. A wall lets light in from the side that is not enclosed by `walls`, whichever way round
 * the outline was drawn; one that encloses nothing from its left.
 */
export function statueWalls(walls: readonly WallSegment[]): Map<string, Pick<WallSegment, 'blocks' | 'direction'>> {
  const spaces = enclosedSpaces(walls);
  const enclosed = (wall: WallSegment, side: 'left' | 'right'): boolean => spaces.some((space) => shapeContains(space, beside(wall, 0.5, side, ASIDE)));
  return new Map(walls.map((wall) => [wall.id, { blocks: 'light', direction: enclosed(wall, 'left') && !enclosed(wall, 'right') ? 'right' : 'left' }]));
}

/** A statue as a light's picture needs it: its walls, and what they surround cut into convex pieces, in world pixels. */
export interface Statue {
  walls: readonly WallSegment[];
  /** What they surround, as far as their middles. */
  space: RoomArea;
  inside: readonly (readonly Point[])[];
}

let known: { walls: readonly WallSegment[]; statues: readonly Statue[] } = { walls: [], statues: [] };

/**
 * The statues among `walls`: outlines closed by statue walls that all let light in from outside.
 * One with a wall that does not (a wall across its inside, one shared with the statue beside it)
 * is none, and its walls are one-way walls like any other. Kept while the statue walls stay the
 * same ones, however often the other walls change (a door on its way).
 */
export function statuesOf(walls: readonly WallSegment[]): readonly Statue[] {
  const own = walls.filter(isStatueWall);
  if (own.length !== known.walls.length || own.some((wall, i) => wall !== known.walls[i])) known = { walls: own, statues: findStatues(own) };
  return known.statues;
}

function findStatues(walls: readonly WallSegment[]): Statue[] {
  const spaces = enclosedSpaces(walls);
  const sides = walls.map((wall) => (['left', 'right'] as const).map((side) => {
    const point = beside(wall, 0.5, side, ASIDE);
    return { space: spaces.findIndex((space) => shapeContains(space, point)), stops: blocksFrom(wall, point, 'light') };
  }));
  const letsIn = (at: (typeof sides)[number]): boolean => at.some(({ space, stops }) => space >= 0 && stops) && at.some(({ space }) => space < 0);
  return spaces.flatMap((space, index) => {
    const around = walls.filter((_, i) => sides[i]!.some((side) => side.space === index));
    if (around.length === 0 || !sides.every((at) => !at.some((side) => side.space === index) || letsIn(at))) return [];
    const ring = space[0]!;
    const outline = Array.from({ length: ring.length / 2 }, (_, i) => ({ x: ring[2 * i]! / Q_SCALE, y: ring[2 * i + 1]! / Q_SCALE }));
    return [{ walls: around, space, inside: filledPieces(outline) }];
  });
}

/** How near a statue's wall a bridge ends to join it, in pixels. */
const JOINED = 1.5;
const opened = new WeakMap<readonly WallSegment[], readonly WallSegment[]>();

/**
 * The sealed walls of a scene without the bridges between two corners of one statue: its outline is
 * closed already, and a bridge, which stops light both ways, would lie on its short walls and
 * across its inside and keep the light off it. The same list where there are none, and each time.
 */
export function withoutStatueBridges(sealed: readonly WallSegment[]): readonly WallSegment[] {
  let walls = opened.get(sealed);
  if (!walls) {
    const statues = statuesOf(sealed);
    const isIts = ({ id, blocks, direction, p1, p2 }: WallSegment): boolean => id.startsWith('seal:') && blocks === 'light' && !direction
      && statues.some((statue) => [p1, p2].every((end) => statue.walls.some((wall) => distanceTo(wall, end) <= JOINED)));
    const kept = statues.length === 0 ? sealed : sealed.filter((wall) => !isIts(wall));
    opened.set(sealed, walls = kept.length === sealed.length ? sealed : kept);
  }
  return walls;
}
