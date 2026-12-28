import { describe, expect, it } from 'vitest';
import type { Point } from '../../src/app/types/visionTypes';
import type { WallChannel, WallSegment } from '../../src/app/types/wallTypes';
import { computeVisibility, pointInPolygon, visibleOutline, wallsInReach } from '../../src/app/vision/visibility';
import { raySegmentIntersect } from '../../src/app/vision/visionGeometry';
import { chainsTrial, corridorsTrial, roomsTrial, wallKindsTrial, type VisibilityTrial } from '../helpers/visibilityScenes';

function wall(id: string, x1: number, y1: number, x2: number, y2: number, rest: Partial<WallSegment> = {}): WallSegment {
  return { id, kind: 'wall', type: 'solid', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, ...rest };
}

/** Walls far to the east of everything, so that a scene has enough of them for the wide search. */
const PAD = Array.from({ length: 100 }, (_, i) => wall(`pad-${i}`, 5000 + i * 3, 0, 5000 + i * 3, 2));

/** How far `polygon`, seen from `origin`, reaches at `angle`. */
function reachAt(origin: Point, polygon: readonly Point[], angle: number): number {
  let reach = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const t = raySegmentIntersect(origin, angle, polygon[j]!, polygon[i]!);
    if (Number.isFinite(t)) reach = Math.max(reach, t);
  }
  return reach;
}

/** The first wall in the way at `angle`, asked of every wall. */
function truth(origin: Point, radius: number, blocking: readonly WallSegment[], angle: number): number {
  return blocking.reduce((nearest, { p1, p2 }) => Math.min(nearest, raySegmentIntersect(origin, angle, p1, p2)), radius);
}

/** The farthest the outline sees past the first wall in the way, over `rays` angles, and the most it lacks; angles within a hair of a wall's end aside, where the outline jumps. */
function errors({ origin, radius, walls, channel }: { origin: Point; radius: number; walls: readonly WallSegment[]; channel?: WallChannel }, rays = 400): { past: number; short: number } {
  const outline = visibleOutline(origin, radius, walls, undefined, channel);
  const blocking = wallsInReach(walls, origin, radius, channel);
  const ends = blocking.flatMap(({ p1, p2 }) => [p1, p2]).map((p) => Math.atan2(p.y - origin.y, p.x - origin.x)).sort((a, b) => a - b);
  let past = 0, short = 0;
  for (let i = 0; i < rays; i++) {
    const angle = -Math.PI + ((i + 0.37) * 2 * Math.PI) / rays;
    if (ends.some((end) => Math.abs(end - angle) < 5e-5)) continue;
    const first = truth(origin, radius, blocking, angle), seen = reachAt(origin, outline, angle);
    // Between two rays the edge of the radius is a chord: short of the circle, never past it.
    past = Math.max(past, seen - first);
    short = Math.max(short, Math.min(first, radius * Math.cos(Math.PI / 64)) - seen);
  }
  return { past, short };
}

/** `walls` as the store holds them: frozen, down to their ends. */
function frozen(walls: readonly WallSegment[]): readonly WallSegment[] {
  return Object.freeze(walls.map((w) => Object.freeze({ ...w, p1: Object.freeze({ ...w.p1 }), p2: Object.freeze({ ...w.p2 }) })));
}

describe('computeVisibility on the walls of a store', () => {
  it.each([
    ['whose nearest point lies on the radius', { x: 340, y: 305 }, 35, wall('w', 300, 300, 310, 324)],
    ['that blocks from one side, asked from its line', { x: 303, y: 336 }, 1000, wall('w', 300, 300, 301, 312, { direction: 'left' })],
  ] as const)('answers for a frozen wall %s to the last bit as for one that may be written', (_, origin, radius, w) => {
    expect(computeVisibility(origin, radius, frozen([w]), undefined, 'light')).toEqual(computeVisibility(origin, radius, [w], undefined, 'light'));
  });
});

describe('visibleOutline', () => {
  const families: [string, (seed: number) => VisibilityTrial][] = [['rooms', roomsTrial], ['chains', (seed) => chainsTrial(seed)], ['corridors', corridorsTrial], ['kinds of walls', wallKindsTrial]];
  it.each(families)('sees as far as the first wall and no farther: %s', (_, trial) => {
    for (let seed = 1; seed <= 12; seed++) {
      const { walls, calls } = trial(seed);
      for (const { origin, radius, channel } of calls.slice(0, 6)) {
        const { past, short } = errors({ origin, radius, walls, ...(channel && { channel }) });
        expect(past, `seed ${seed}`).toBeLessThan(0.01);
        expect(short, `seed ${seed}`).toBeLessThan(0.01);
      }
    }
  });

  it.each([0, 1e-12, 2e-11, 9e-11, 2e-10, 1e-8, 1e-6, 1e-3, 0.5])('sees nothing through the wall behind one it stands %s px from', (gap) => {
    for (const rest of [{}, { blocks: 'light' }, { direction: 'left' }, { direction: 'right' }] as Partial<WallSegment>[]) {
      const walls = [wall('near', -6, gap, 6, gap, rest), wall('back', -4000, 500, 4000, 500), ...PAD];
      const outline = visibleOutline({ x: 0, y: 0 }, 3000, walls, undefined, 'sight');
      expect(Math.max(...outline.map(({ y }) => y))).toBeLessThan(500.01);
    }
  });

  it.each([0, 0.5, 1.5, Math.PI / 2])('follows walls that cross, or leave the radius, wherever they lie (turned by %s)', (turn) => {
    const turned = (x: number, y: number): [number, number] => [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)];
    const crossing = [wall('a', ...turned(-420, -200), ...turned(-300, 230)), wall('b', ...turned(-300, -200), ...turned(-420, 230))];
    const leaving = [wall('c', ...turned(-400, 2), ...turned(-900, 40))];
    for (const walls of [crossing, leaving]) {
      const { past, short } = errors({ origin: { x: 0, y: 0 }, radius: 500, walls: [...walls, ...PAD] }, 2000);
      expect(past).toBeLessThan(0.01);
      expect(short).toBeLessThan(0.01);
    }
  });

  it('is not fooled by a wall whose line all but passes through the viewer', () => {
    const blocked = visibleOutline({ x: 500, y: 500 }, 200, [wall('far', 650, 200, 650, 700), wall('near', 250, 500 + 1e-11, 750, 500)], undefined, 'sight');
    expect(pointInPolygon({ x: 600, y: 502 }, blocked)).toBe(false);
    const cone = { facing: Math.PI, angle: Math.PI / 2, apex: 35 };
    const open = visibleOutline({ x: 1000.00001, y: 350 }, 500, [wall('up', 1000, 950, 1000, 350), wall('across', 850, 150, 250, 550)], cone, 'sight');
    expect(pointInPolygon({ x: 800, y: 328 }, open)).toBe(true);
    for (const beside of [0.001, 0.002, 0.004, 0.01]) {
      const past = visibleOutline({ x: 400 + beside, y: 150 }, 500, [wall('a', 150, 450, 150, 0), wall('b', 400, 600, 400, 150)], cone, 'sight');
      expect(pointInPolygon({ x: 200, y: 100 }, past), `${beside} px beside the wall's line`).toBe(true);
    }
  });

  it.each([90, 120, 180, 270])('keeps what lies behind a wall out of a cone of %s degrees whose sides or middle point at the seam', (degrees) => {
    for (const x of [420, 460, 500, 540]) {
      for (const facing of [Math.PI, Math.PI - (degrees * Math.PI) / 360, (degrees * Math.PI) / 360 - Math.PI]) {
        const origin = { x, y: 500 }, cone = { facing, angle: (degrees * Math.PI) / 180, apex: 35 };
        const outline = visibleOutline(origin, 500, [wall('w', 350, 500, 350, 750)], cone, 'sight');
        for (const y of [505, 520, 535, 560]) expect(pointInPolygon({ x: 150, y }, outline), `from ${x}, y ${y}`).toBe(false);
      }
    }
  });

  it.each([150, 200, 600])('sees through none of %s walls listed in the order that is worst to sort', (count) => {
    const order = Array.from({ length: count }, (_, i) => i);
    for (let i = count - 20; i >= 0; i -= 2) {
      const j = Math.floor((i + count - 1) / 2);
      [order[i + 1], order[j]] = [order[j]!, order[i + 1]!];
    }
    const at = (radius: number, angle: number): [number, number] => [1000 + radius * Math.cos(angle), 1000 + radius * Math.sin(angle)];
    const walls = order.map((k) => wall(`s${k}`, ...at(450, -2.95 + (5.9 * k) / count), ...at(680, -2.95 + (5.9 * (k + 0.8)) / count)));
    expect(errors({ origin: { x: 1000, y: 1000 }, radius: 1000, walls }, 4000).past).toBeLessThan(0.01);
  });

  it('writes a fraction of the corners the full sweep writes for the same area', () => {
    const { walls, calls } = chainsTrial(1);
    const { origin, radius } = calls[0]!;
    const full = computeVisibility(origin, radius, walls), outline = visibleOutline(origin, radius, walls);
    expect(outline.length).toBeLessThan(full.length / 4);
  });
});
