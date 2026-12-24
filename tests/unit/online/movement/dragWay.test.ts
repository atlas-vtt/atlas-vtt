import { describe, expect, it } from 'vitest';
import { follow, moveWallsOf, reaches, setCorners, stopAtWalls, through, trailBehind, wayFrom, wayPath, withCorner, type Point, type WayLimit, type WayRules, type WayStep } from '../../../../src/app/online/movement/index.ts';

const CELL = 10;
const at = (column: number, row: number): Point => ({ x: column * CELL + 5, y: row * CELL + 5 });
const cell = ({ x, y }: Point): string => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;

function rules(...walls: (readonly [number, number, number, number])[]): WayRules {
  const built = moveWallsOf(walls, 1);
  return { reaches: (a, b) => reaches(built, a, b), land: (a, b) => stopAtWalls(built, a, b), snap: ({ x, y }) => at(Math.floor(x / CELL), Math.floor(y / CELL)), cell: CELL };
}
/** Five feet a cell, diagonals as straight steps. */
const limit = (left: number): WayLimit => ({ left, cost: (path) => path.slice(1).reduce((sum, p, i) => sum + Math.max(Math.abs(p.x - path[i]!.x), Math.abs(p.y - path[i]!.y)), 0) / CELL * 5 });
const drag = (from: Point, places: readonly Point[], by: WayRules, most: WayLimit | null = null): WayStep => places.reduce((step, place) => follow(step, place, by, most), wayFrom(from, by));
const cells = ({ way }: WayStep): string[] => wayPath(way).map(cell);

describe('the way of a dragged token', () => {
  it('is the straight line from where it began while nothing stands between', () => {
    expect(cells(drag(at(0, 0), [at(3, 0), at(5, 2), at(5, 5)], rules()))).toEqual(['0,0', '5,5']);
  });

  it('keeps the corners set by hand, and sets none twice on one place', () => {
    const open = rules();
    let step = drag(at(0, 0), [at(4, 0)], open);
    step = { ...step, way: withCorner(withCorner(step.way)) };
    step = follow(step, at(4, 4), open);
    expect(cells(step)).toEqual(['0,0', '4,0', '4,4']);
    expect(setCorners(step.way).map(cell)).toEqual(['4,0']);
    // Back in sight of the start the corner stays: it was meant.
    expect(cells(follow(step, at(0, 4), open))).toEqual(['0,0', '4,0', '0,4']);
  });

  /** A wall across from the left edge to x 50, between rows 1 and 2: the way round is at column 5. */
  const WALL = [-100, 20, 50, 20] as const;

  it('bends round a wall like a rope, at its tightest, and lets go of the bend once the start sees the token again', () => {
    const walled = rules(WALL);
    // Wide round the wall's end: the rope still lies close to it.
    const round = drag(at(0, 0), [at(4, 1), at(8, 1), at(8, 3), at(4, 4), at(0, 4)], walled);
    const path = cells(round);
    expect(path[0]).toBe('0,0');
    expect(path.at(-1)).toBe('0,4');
    for (const [index, point] of wayPath(round.way).slice(1).entries()) expect(walled.reaches(wayPath(round.way)[index]!, point)).toBe(true);
    expect(wayPath(round.way).slice(1, -1).every(({ x }) => x < 70)).toBe(true);
    const back = [at(4, 4), at(8, 3), at(8, 1), at(4, 1)].reduce((step, place) => follow(step, place, walled), round);
    expect(cells(back)).toEqual(['0,0', '4,1']);
  });

  it('goes to the corners a page names that it did not have, and to none a second time', () => {
    const open = rules();
    const start = drag(at(0, 0), [at(2, 0)], open);
    const named = through(start, [at(4, 0), at(4, 4)], open);
    expect(cells(follow(named, at(0, 4), open))).toEqual(['0,0', '4,0', '4,4', '0,4']);
    expect(through(named, [at(4, 0), at(4, 4)], open)).toBe(named);
  });
});

describe('a limit on the way', () => {
  it('ends the way where no more is left, along the line to the pointer', () => {
    const step = drag(at(0, 0), [at(20, 0)], rules(), limit(30));
    expect(cells(step)).toEqual(['0,0', '6,0']);
    expect(cells(follow(step, at(3, 0), rules(), limit(30)))).toEqual(['0,0', '3,0']);
    expect(cells(drag(at(0, 0), [at(20, 0)], rules(), limit(0)))).toEqual(['0,0', '0,0']);
  });

  it('counts the way through its corners, not the line across', () => {
    const open = rules();
    let step = drag(at(0, 0), [at(4, 0)], open, limit(30));
    step = follow({ ...step, way: withCorner(step.way) }, at(4, 9), open, limit(30));
    expect(cells(step)).toEqual(['0,0', '4,0', '4,2']);
  });

  it('counts the way round a wall, so a token on its other side cannot go as far as the line across says', () => {
    const walled = rules([-100, 20, 50, 20]);
    const places = [at(3, 1), at(5, 1), at(5, 2), at(4, 3), at(2, 3), at(0, 3)];
    const free = drag(at(0, 1), places, walled);
    expect(cell(free.way.landing)).toBe('0,3');
    const held = drag(at(0, 1), places, walled, limit(40));
    expect(limit(40).cost(wayPath(held.way))).toBeLessThanOrEqual(40);
    // Straight across it would be ten feet; round the wall forty lead no farther than here.
    expect(held.way.landing.x).toBeGreaterThan(at(1, 3).x);
  });
});

describe('a token that follows another', () => {
  it('comes along on the leader\'s way, a cell behind', () => {
    const path = [at(1, 0), at(4, 0), at(4, 4)];
    const trailed = trailBehind(at(0, 0), path, CELL, rules());
    expect(cell(trailed!.at)).toBe('4,3');
    expect(trailed!.path.map(cell)).toEqual(['0,0', '1,0', '4,0', '4,3']);
  });

  it('takes the leader\'s place as it steps away, and stays while the leader has not left its side', () => {
    expect(cell(trailBehind(at(0, 0), [at(1, 0), at(2, 0)], CELL, rules())!.at)).toBe('1,0');
    expect(trailBehind(at(0, 0), [at(1, 0), at(1, 0)], CELL, rules())).toBeNull();
  });

  it('never goes through a wall: it stays where none of the way is in its reach, and stops where a leg is barred', () => {
    const wall = [30, -100, 30, 100] as const;
    expect(trailBehind(at(0, 0), [at(5, 0), at(8, 0)], CELL, rules(wall))).toBeNull();
    // The leader went through (the GM may): the follower ends before the wall.
    expect(trailBehind(at(0, 0), [at(1, 0), at(8, 0)], CELL, rules(wall))!.at.x).toBeLessThan(30);
  });

  it('goes no farther than it may still go', () => {
    const trailed = trailBehind(at(0, 0), [at(1, 0), at(9, 0)], CELL, rules(), limit(20));
    expect(cell(trailed!.at)).toBe('4,0');
    expect(trailBehind(at(0, 0), [at(1, 0), at(9, 0)], CELL, rules(), limit(0))).toBeNull();
  });
});
