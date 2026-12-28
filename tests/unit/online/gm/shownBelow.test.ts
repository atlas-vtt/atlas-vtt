import { describe, expect, it } from 'vitest';
import { levelStack, stackGrid, VOID, type LevelStack } from '../../../../src/app/levels/levelStack';
import { litSurroundings, ShownBelow, shownStack, wallsBetween, type Source, type WorldBox } from '../../../../src/app/online/gm/below/shownBelow.ts';
import type { LevelSurface } from '../../../../src/app/types/sceneLevelTypes';
import type { Point } from '../../../../src/app/types/visionTypes';
import type { WallSegment } from '../../../../src/app/types/wallTypes';
import { seeded } from './seeded.ts';

const box = (x: number, y: number, width: number, height: number): Point[] => [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
const opening = (id: string, polygon: Point[]): LevelSurface => ({ id, kind: 'level-surface', level: 'top', open: true, polygon });
/** A view of `top` open on `openings`, over `middle` with floor on `middleFloor` alone, over `ground`. */
function stackOf(openings: Point[][], middleOpen: Point[][]): LevelStack {
  return levelStack(
    { id: 'top', surfaces: openings.map((polygon, at) => opening(`t${at}`, polygon)) },
    [{ id: 'middle', surfaces: middleOpen.map((polygon, at) => opening(`m${at}`, polygon)) }, { id: 'ground', surfaces: [] }],
    ['middle', 'ground'], stackGrid({ width: 400, height: 400 }),
  );
}
const wall = (id: string, p1: Point, p2: Point): WallSegment => ({ id, kind: 'wall', type: 'solid', p1, p2 } as WallSegment);

describe('the floors an open one shows', () => {
  it('are counted without one the view passes by, so players cannot tell there is one', () => {
    const stack = stackOf([box(100, 100, 50, 50)], [box(0, 0, 400, 400)]);
    const shown = shownStack(stack)!;
    expect(shown.levels).toEqual(['top', 'ground']);
    expect(new Set(shown.cells)).toEqual(new Set([1]));
    expect(shownStack(stackOf([], []))).toBeNull();
    const both = stackOf([box(100, 100, 50, 50)], [box(100, 100, 25, 50)]);
    expect(shownStack(both)).toBe(both);
  });

  it('are none where nothing lies below', () => {
    const chasm: LevelStack = { ...stackOf([box(100, 100, 50, 50)], []), cells: new Uint8Array(2500).fill(VOID) };
    expect(shownStack(chasm)).toBeNull();
  });
});

describe('what reaches an opening', () => {
  const shown = new ShownBelow(stackOf([box(100, 100, 50, 50), box(300, 300, 20, 20)], []), 1);

  it('touches a place that shows the floor, not the ground between two openings', () => {
    expect(shown.box).toEqual({ x: 101, y: 101, width: 218, height: 218 });
    expect(shown.touches(box(140, 140, 100, 100))).toBe(true);
    expect(shown.touches(box(200, 200, 60, 60))).toBe(false);
    expect(shown.touches(box(330, 10, 60, 200))).toBe(false);
    // A place it lies wholly around counts too
    expect(shown.touches(box(0, 0, 400, 400))).toBe(true);
  });

  it('keeps every wall in the way of a light or an eye, and says none of the others', () => {
    const source: Source = { from: [{ x: 20, y: 125 }], range: 400 };
    const at: WorldBox = { x: 100, y: 100, width: 50, height: 50 };
    const walls = [wall('between', { x: 60, y: 90 }, { x: 60, y: 130 }), wall('behind', { x: 10, y: 0 }, { x: 10, y: 400 }), wall('beside', { x: 40, y: 300 }, { x: 200, y: 300 }), wall('inside', { x: 120, y: 110 }, { x: 120, y: 120 })];
    expect(wallsBetween(walls, [source], at).map(({ id }) => id)).toEqual(['between', 'inside']);
    expect(wallsBetween(walls, [{ ...source, range: 30 }], at)).toEqual([]);
    expect(wallsBetween(walls, [], at)).toEqual([]);
    expect(litSurroundings(at, 10)).toEqual({ x: 70, y: 70, width: 110, height: 110 });
  });

  it('never leaves out a wall that crosses a line of light (500 random scenes)', () => {
    const random = seeded(7);
    const place = (): Point => ({ x: random() * 1000, y: random() * 1000 });
    const side = (o: Point, a: Point, b: Point): number => Math.sign((a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x));
    const crosses = (a: Point, b: Point, { p1, p2 }: WallSegment): boolean => side(a, b, p1) !== side(a, b, p2) && side(p1, p2, a) !== side(p1, p2, b);
    let crossed = 0;
    for (let trial = 0; trial < 500; trial++) {
      const from = place();
      const corner = place();
      const at: WorldBox = { ...corner, width: random() * 200, height: random() * 200 };
      const range = 200 + random() * 800;
      const walls = Array.from({ length: 12 }, (_, i) => wall(String(i), place(), place()));
      const kept = new Set(wallsBetween(walls, [{ from: [from], range }], at).map(({ id }) => id));
      for (let line = 0; line < 20; line++) {
        const to = { x: at.x + random() * at.width, y: at.y + random() * at.height };
        if (Math.hypot(to.x - from.x, to.y - from.y) > range) continue;
        for (const one of walls) {
          if (!crosses(from, to, one)) continue;
          crossed++;
          expect(kept.has(one.id)).toBe(true);
        }
      }
    }
    expect(crossed).toBeGreaterThan(1000);
  });
});
